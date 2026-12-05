'use client'

/**
 * useConsoleOutput — driver de salida en vivo para la nueva consola "Lumen" (vista Escena).
 *
 * Reproduce EXACTAMENTE las llamadas de broadcast + bridge que hace
 * web/components/operator/LiveOutputPanel.tsx, de modo que proyectar desde la
 * consola nueva siga funcionando igual (BroadcastChannel para las ventanas de
 * navegador + LumenBridge para la app nativa: slides, modos, fondo, transición,
 * mensaje/hora de escenario y lectura de estado nativo → NDI/pantallas).
 *
 * La pieza clave es `currentSlideId` del store de Zustand: al fijarlo se proyecta
 * una diapositiva. La consola escribe ese id (projectSlide) y este hook difunde el
 * cambio, igual que LiveOutputPanel.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Song, SongSlide, useAppStore } from '@/lib/store'
import { useWorkspace } from '@/lib/workspace-provider'
import { db } from '@/lib/db/client'
import { LiveOutputBroadcaster } from '@/lib/broadcast'
import { LumenBridge, LumenScreen, getGlobalBridge } from '@/lib/lumen-bridge'
import { resolveTypography } from '@lumen/shared'
import type { Typography, NativeState } from '@lumen/shared'
import type { SongTypography } from '@/lib/typography'
import { parseBibleVerseSlideContent, getBibleVerseSlideText } from '@/lib/bible-slides'

export type OutputMode = 'slide' | 'logo' | 'announcement' | 'clear'
export type ModeButton = 'logo' | 'announcement' | 'clear' | 'black'
export type TransitionType = 'none' | 'fade' | 'fade-slow'

type SongBackgroundType = 'none' | 'image' | 'video'
interface SongBackground {
  backgroundType: SongBackgroundType
  backgroundUrl: string | null
}

// ─── Helpers portados de LiveOutputPanel ────────────────────────────────────

function toCssWeight(value: unknown): number | string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(Math.max(Math.round(value), 100), 900)
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const numeric = Number(trimmed)
    if (Number.isFinite(numeric)) {
      return Math.min(Math.max(Math.round(numeric), 100), 900)
    }
    if (trimmed === 'normal' || trimmed === 'bold' || trimmed === 'bolder' || trimmed === 'lighter') {
      return trimmed
    }
  }
  return null
}

export function resolveSlideFontWeight(slide: any): number | string {
  const candidates = [
    slide?.font_weight,
    slide?.fontWeight,
    slide?.songTypography?.weight,
    slide?.songTypography?.font_weight,
  ]
  for (const candidate of candidates) {
    const resolved = toCssWeight(candidate)
    if (resolved !== null) return resolved
  }
  return 500
}

function resolveSongBackground(song: Song | null): SongBackground {
  const s = song as (Song & { background_type?: SongBackgroundType | null; background_url?: string | null }) | null
  const backgroundType = s?.background_type
  const backgroundUrl = s?.background_url || null
  if (backgroundType === 'image' || backgroundType === 'video') {
    return { backgroundType, backgroundUrl }
  }
  return { backgroundType: 'none', backgroundUrl: null }
}

// Mapea la SongTypography snake_case del web al contrato camelCase Typography,
// dejando ganar los overrides por diapositiva. Igual que LiveOutputPanel.
function buildResolvedTypography(
  songTypography: SongTypography | null | undefined,
  overrides: { fontSize?: number; lineHeight?: number; letterSpacing?: number; fontWeight?: number | string },
): Typography {
  const input: Partial<Typography> = {}
  const st = songTypography
  if (st) {
    if (typeof st.font_family === 'string') input.fontFamily = st.font_family
    const songWeight = typeof st.font_weight === 'number' ? st.font_weight : (typeof st.weight === 'number' ? st.weight : undefined)
    if (typeof songWeight === 'number') input.fontWeight = songWeight
    if (typeof st.font_size === 'number') input.fontSize = st.font_size
    if (typeof st.line_height === 'number') input.lineHeight = st.line_height
    if (typeof st.letter_spacing === 'number') input.letterSpacing = st.letter_spacing
    if (typeof st.color === 'string') input.color = st.color
    if (typeof st.shadow === 'string') input.textShadow = st.shadow
    if (st.text_transform) input.textTransform = st.text_transform
  }
  if (typeof overrides.fontSize === 'number') input.fontSize = overrides.fontSize
  if (typeof overrides.lineHeight === 'number') input.lineHeight = overrides.lineHeight
  if (typeof overrides.letterSpacing === 'number') input.letterSpacing = overrides.letterSpacing
  if (typeof overrides.fontWeight === 'number') input.fontWeight = overrides.fontWeight
  return resolveTypography(input)
}

function readStoredTransition(): TransitionType {
  if (typeof window === 'undefined') return 'none'
  const stored = localStorage.getItem('transition-type')
  return stored === 'fade' || stored === 'fade-slow' ? stored : 'none'
}

export interface ConsoleOutput {
  mode: OutputMode
  /** Botón de modo que queda marcado (Limpiar nunca queda marcado). */
  activeButton: Exclude<ModeButton, 'clear'> | null
  transitionType: TransitionType
  clockOn: boolean
  currentTime: string
  stageMessage: string
  verseText: string
  verseLoading: boolean
  bibleFontSize: number
  logoUrl: string | null
  announcementUrl: string | null
  // Estado del bridge nativo
  connected: boolean
  screens: LumenScreen[]
  screensCount: number
  ndiAvailable: boolean | undefined
  nativeVersion: string | undefined
  // Acciones
  projectSlide: (slideId: string) => void
  pressMode: (button: ModeButton) => void
  cycleTransition: () => void
  sendStageMessage: (message: string) => void
  clearStageMessage: () => void
  toggleClock: () => void
  stageShowMessage: boolean
  toggleStageMessages: () => void
  /** Logo/anuncio cambiados desde Configuración. */
  setAssets: (assets: { logoUrl: string | null; announcementUrl: string | null }) => void
}

export function useConsoleOutput(song: Song | null, slides: SongSlide[]): ConsoleOutput {
  const { activeWorkspaceId } = useWorkspace()
  const { currentSlideId, setCurrentSlideId } = useAppStore()

  const broadcasterRef = useRef<LiveOutputBroadcaster | null>(null)
  const bridgeRef = useRef<LumenBridge | null>(null)
  const outputModeRef = useRef<OutputMode>('clear')
  const previousSlideIdRef = useRef<string | null>(currentSlideId ?? null)
  const lastSlideForBridgeRef = useRef<{ main: any; stage: any } | null>(null)
  const lastBroadcastSlideRef = useRef<any | null>(null)
  const lastBackgroundRef = useRef<SongBackground>({ backgroundType: 'none', backgroundUrl: null })
  const transitionTypeRef = useRef<TransitionType>(readStoredTransition())

  const [mode, setMode] = useState<OutputMode>('clear')
  const [activeButton, setActiveButton] = useState<Exclude<ModeButton, 'clear'> | null>(null)
  const [transitionType, setTransitionTypeState] = useState<TransitionType>(readStoredTransition)
  const [clockOn, setClockOn] = useState(true)
  const [stageShowMessage, setStageShowMessage] = useState(true)
  const stageConfigRef = useRef({ showTime: true, showMessage: true })
  const [currentTime, setCurrentTime] = useState(() => new Date().toLocaleTimeString())
  const [stageMessage, setStageMessageDisplay] = useState('')
  const [verseText, setVerseText] = useState('')
  const [verseLoading, setVerseLoading] = useState(false)
  const [bibleFontSize, setBibleFontSize] = useState(80)
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [announcementUrl, setAnnouncementUrl] = useState<string | null>(null)

  const [connected, setConnected] = useState(false)
  const [screens, setScreens] = useState<LumenScreen[]>([])
  const [nativeState, setNativeState] = useState<NativeState | null>(null)

  const currentSlide = currentSlideId ? slides.find((s) => s.id === currentSlideId) ?? null : null

  const setTransitionTypeSync = useCallback((t: TransitionType) => {
    transitionTypeRef.current = t
    setTransitionTypeState(t)
    if (typeof window !== 'undefined') localStorage.setItem('transition-type', t)
  }, [])

  // ── Broadcaster + estado de modo inicial ──────────────────────────────────
  useEffect(() => {
    broadcasterRef.current = new LiveOutputBroadcaster()
    const storedMode = typeof window !== 'undefined' ? localStorage.getItem('output-mode') : null
    if (storedMode === 'slide' || storedMode === 'logo' || storedMode === 'announcement' || storedMode === 'clear') {
      setMode(storedMode)
      outputModeRef.current = storedMode
      if (storedMode === 'logo' || storedMode === 'announcement') setActiveButton(storedMode)
    }
    return () => {
      broadcasterRef.current?.close()
      broadcasterRef.current = null
    }
  }, [])

  useEffect(() => {
    outputModeRef.current = mode
    if (typeof window !== 'undefined') localStorage.setItem('output-mode', mode)
  }, [mode])

  // ── Bridge nativo (singleton compartido) ───────────────────────────────────
  useEffect(() => {
    const bridge = getGlobalBridge()
    if (!bridge) return

    bridge.onConnectionChange = (isConnected) => {
      setConnected(isConnected)
      if (!isConnected) setNativeState(null)
      if (isConnected) {
        bridge.sendBackground(lastBackgroundRef.current.backgroundType, lastBackgroundRef.current.backgroundUrl)
        bridge.sendDisplayMode(outputModeRef.current)
        if (outputModeRef.current === 'slide' && lastSlideForBridgeRef.current) {
          bridge.sendSlide('main', lastSlideForBridgeRef.current.main)
          bridge.sendSlide('stage', lastSlideForBridgeRef.current.stage)
        }
        bridge.sendStageTime(new Date().toLocaleTimeString())
        bridge.sendStageConfig(stageConfigRef.current.showTime, stageConfigRef.current.showMessage)
      }
    }
    bridge.onScreensDetected = (detected) => setScreens(detected)
    bridge.onState = (state) => setNativeState(state)
    bridgeRef.current = bridge

    setConnected(bridge.isConnected)
    if (bridge.isConnected) bridge.requestScreens()

    return () => {
      bridge.onConnectionChange = undefined
      bridge.onScreensDetected = undefined
      bridge.onState = undefined
      bridgeRef.current = null
    }
  }, [])

  // ── Ajustes de workspace (logo/anuncio/tamaño biblia/transición) ───────────
  useEffect(() => {
    if (!activeWorkspaceId) return
    const load = async () => {
      const { data, error } = await db
        .from('workspace_settings')
        .select('logo_url, announcement_url, bible_font_size, transition_type, stage_show_time, stage_show_message')
        .eq('workspace_id', activeWorkspaceId)
        .maybeSingle()
      if (error) {
        console.error('[Console] Error cargando workspace_settings:', error)
        return
      }
      if (data?.logo_url) setLogoUrl(data.logo_url)
      if (data?.announcement_url) setAnnouncementUrl(data.announcement_url)
      if (typeof data?.bible_font_size === 'number') setBibleFontSize(data.bible_font_size)
      const t = data?.transition_type
      if (t === 'none' || t === 'fade' || t === 'fade-slow') setTransitionTypeSync(t)
      if (typeof data?.stage_show_time === 'boolean') setClockOn(data.stage_show_time)
      if (typeof data?.stage_show_message === 'boolean') setStageShowMessage(data.stage_show_message)
    }
    load()
  }, [activeWorkspaceId, setTransitionTypeSync])

  // ── Fondo de canción ────────────────────────────────────────────────────────
  useEffect(() => {
    const b = broadcasterRef.current
    if (!b) return
    const { backgroundType, backgroundUrl } = resolveSongBackground(song)
    b.sendSongBackground(backgroundType, backgroundUrl)
    lastBackgroundRef.current = { backgroundType, backgroundUrl }
    bridgeRef.current?.sendBackground(backgroundType, backgroundUrl)
    if (typeof window !== 'undefined') {
      localStorage.setItem('current-song-background', JSON.stringify({ backgroundType, backgroundUrl }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id])

  // ── Limpiar al deseleccionar canción ────────────────────────────────────────
  useEffect(() => {
    if (!song && broadcasterRef.current) {
      broadcasterRef.current.sendDisplayMode('clear')
      broadcasterRef.current.sendSongBackground('none', null)
      if (typeof window !== 'undefined') {
        localStorage.removeItem('current-slide')
        localStorage.removeItem('current-song-background')
      }
    }
  }, [song])

  // ── Difusión del cambio de diapositiva (la pieza central) ──────────────────
  useEffect(() => {
    const b = broadcasterRef.current
    if (!currentSlide || !b) {
      previousSlideIdRef.current = currentSlideId ?? null
      return
    }

    const fontSize = typeof currentSlide.font_size === 'number' ? currentSlide.font_size : 100
    const lineHeight = typeof currentSlide.line_height === 'number' ? currentSlide.line_height : 1.2
    const letterSpacing = typeof currentSlide.letter_spacing === 'number' ? currentSlide.letter_spacing : 0
    const fontWeight = resolveSlideFontWeight({ ...currentSlide, songTypography: song?.typography || null })
    const resolvedTypography = buildResolvedTypography(song?.typography, { fontSize, lineHeight, letterSpacing, fontWeight })
    const bibleTypography = buildResolvedTypography(song?.typography, { fontSize: bibleFontSize })
    const tr = transitionTypeRef.current

    const slideData = {
      slideId: currentSlide.id,
      songId: song?.id || null,
      content: currentSlide.content,
      fontSize,
      lineHeight,
      letterSpacing,
      fontWeight,
      slideType: currentSlide.type,
      label: currentSlide.label,
      songTypography: song?.typography || null,
    }
    if (typeof window !== 'undefined') localStorage.setItem('current-slide', JSON.stringify(slideData))

    const slideChanged = currentSlideId !== previousSlideIdRef.current
    // Un cambio manual de diapositiva reactiva el modo slide si estaba en clear.
    if (slideChanged && outputModeRef.current === 'clear') {
      outputModeRef.current = 'slide'
      setMode('slide')
      setActiveButton(null)
    }

    if (outputModeRef.current === 'slide' && slideChanged) {
      const broadcastPayload = {
        ...currentSlide,
        songId: song?.id || null,
        songTypography: song?.typography || null,
        lineHeight,
        letterSpacing,
        fontWeight,
        transitionType: tr,
      }
      lastBroadcastSlideRef.current = broadcastPayload
      if (typeof window !== 'undefined') localStorage.setItem('last-broadcast-slide', JSON.stringify(broadcastPayload))
      b.sendSlideChange(broadcastPayload)

      if (currentSlide.type === 'bible_verse') {
        const verseContent = parseBibleVerseSlideContent(currentSlide)
        const commonBible = {
          typography: bibleTypography,
          type: 'bible_verse' as const,
          verseText: '',
          displayReference: verseContent?.displayReference || currentSlide.label,
          bibleVersionName: verseContent?.bibleVersionName || '',
          fontSize: bibleFontSize,
          textAlign: 'center' as const,
          contentPadding: 80,
          transitionType: tr,
          transition: tr,
        }
        lastSlideForBridgeRef.current = { main: { ...commonBible }, stage: { ...commonBible } }
      } else {
        const commonSong = {
          typography: resolvedTypography,
          content: currentSlide.content,
          reference: currentSlide.label,
          type: currentSlide.type,
          fontSize,
          lineHeight,
          letterSpacing,
          fontWeight,
          textAlign: 'center' as const,
          songTypography: song?.typography || null,
          contentPadding: 80,
          transitionType: tr,
          transition: tr,
        }
        lastSlideForBridgeRef.current = { main: { ...commonSong }, stage: { ...commonSong } }
      }

      if (bridgeRef.current?.isConnected && lastSlideForBridgeRef.current) {
        bridgeRef.current.sendSlide('main', lastSlideForBridgeRef.current.main)
        bridgeRef.current.sendSlide('stage', lastSlideForBridgeRef.current.stage)
      }
    }

    previousSlideIdRef.current = currentSlideId ?? null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSlideId, song?.id, song?.typography, currentSlide, bibleFontSize])

  // ── Texto del versículo bíblico ────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!currentSlide || currentSlide.type !== 'bible_verse') {
        setVerseText('')
        return
      }
      setVerseLoading(true)
      try {
        const text = await getBibleVerseSlideText(currentSlide)
        if (cancelled) return
        setVerseText(text)
        if (lastSlideForBridgeRef.current) {
          lastSlideForBridgeRef.current.main.verseText = text
          lastSlideForBridgeRef.current.stage.verseText = text
        }
        if (bridgeRef.current?.isConnected && outputModeRef.current === 'slide' && lastSlideForBridgeRef.current) {
          bridgeRef.current.sendSlide('main', lastSlideForBridgeRef.current.main)
          bridgeRef.current.sendSlide('stage', lastSlideForBridgeRef.current.stage)
        }
      } catch (err) {
        console.error('[Console] Error cargando texto de versículo:', err)
      } finally {
        if (!cancelled) setVerseLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [currentSlide])

  // ── Reloj de escenario ──────────────────────────────────────────────────────
  useEffect(() => {
    const timer = setInterval(() => {
      const t = new Date().toLocaleTimeString()
      setCurrentTime(t)
      if (typeof window !== 'undefined') localStorage.setItem('stage-current-time', t)
      broadcasterRef.current?.sendStageTime(t)
      bridgeRef.current?.sendStageTime(t)
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // ── El mensaje de escenario desaparece a los 10 s (igual que el panel) ─────
  useEffect(() => {
    if (!stageMessage) return
    const timer = setTimeout(() => setStageMessageDisplay(''), 10000)
    return () => clearTimeout(timer)
  }, [stageMessage])

  // ── Acciones ────────────────────────────────────────────────────────────────
  const projectSlide = useCallback(
    (slideId: string) => {
      setCurrentSlideId(slideId)
    },
    [setCurrentSlideId],
  )

  // Logo / Anuncio / Negro quedan activos hasta volver a presionarlos; Limpiar es una acción puntual.
  const restoreSlide = useCallback(() => {
    const b = broadcasterRef.current
    if (!b) return
    setMode('slide')
    outputModeRef.current = 'slide'
    setActiveButton(null)
    b.sendDisplayMode('slide')
    bridgeRef.current?.sendDisplayMode('slide')
    if (lastBroadcastSlideRef.current) {
      b.sendSlideChange(lastBroadcastSlideRef.current)
      if (bridgeRef.current?.isConnected && lastSlideForBridgeRef.current) {
        bridgeRef.current.sendSlide('main', lastSlideForBridgeRef.current.main)
        bridgeRef.current.sendSlide('stage', lastSlideForBridgeRef.current.stage)
      }
    }
  }, [])

  const pressMode = useCallback(
    (button: ModeButton) => {
      const b = broadcasterRef.current
      if (!b) return

      if (button === 'clear') {
        // Acción puntual: deja la salida limpia y olvida la diapositiva; no queda «seleccionado».
        setMode('clear')
        outputModeRef.current = 'clear'
        setActiveButton(null)
        b.sendDisplayMode('clear')
        bridgeRef.current?.sendDisplayMode('clear')
        lastBroadcastSlideRef.current = null
        lastSlideForBridgeRef.current = null
        return
      }

      // Segundo clic en el botón activo → vuelve la diapositiva que estaba al aire.
      if (activeButton === button) {
        restoreSlide()
        return
      }

      setActiveButton(button)
      if (button === 'logo') {
        setMode('logo')
        outputModeRef.current = 'logo'
        b.sendDisplayMode('logo', { logoUrl })
        bridgeRef.current?.sendDisplayMode('logo', { logoUrl })
      } else if (button === 'announcement') {
        setMode('announcement')
        outputModeRef.current = 'announcement'
        b.sendDisplayMode('announcement', { announcementUrl })
        bridgeRef.current?.sendDisplayMode('announcement', { announcementUrl })
      } else {
        // Negro: el nativo no tiene un modo propio; se apaga la salida (clear) pero se recuerda la
        // diapositiva para restaurarla al desactivarlo.
        setMode('clear')
        outputModeRef.current = 'clear'
        b.sendDisplayMode('clear')
        bridgeRef.current?.sendDisplayMode('clear')
      }
    },
    [logoUrl, announcementUrl, activeButton, restoreSlide],
  )

  const cycleTransition = useCallback(() => {
    const order: TransitionType[] = ['none', 'fade', 'fade-slow']
    const next = order[(order.indexOf(transitionTypeRef.current) + 1) % order.length]
    setTransitionTypeSync(next)
  }, [setTransitionTypeSync])

  const sendStageMessage = useCallback((message: string) => {
    const trimmed = message.trim()
    if (!trimmed) return
    setStageMessageDisplay(trimmed)
    if (typeof window !== 'undefined') localStorage.setItem('stage-current-message', trimmed)
    broadcasterRef.current?.sendStageMessage(trimmed)
    bridgeRef.current?.sendStageMessage(trimmed)
  }, [])

  const clearStageMessage = useCallback(() => {
    setStageMessageDisplay('')
    if (typeof window !== 'undefined') localStorage.removeItem('stage-current-message')
    broadcasterRef.current?.sendStageMessage('')
    bridgeRef.current?.sendStageMessage('')
  }, [])

  // ── Configuración de escenario (hora / mensajes): pantallas + persistencia ──
  useEffect(() => {
    stageConfigRef.current = { showTime: clockOn, showMessage: stageShowMessage }
    broadcasterRef.current?.sendStageConfig(clockOn, stageShowMessage)
    bridgeRef.current?.sendStageConfig(clockOn, stageShowMessage)
  }, [clockOn, stageShowMessage])

  const saveStageConfig = useCallback(
    (patch: { stage_show_time?: boolean; stage_show_message?: boolean }) => {
      if (!activeWorkspaceId) return
      db.from('workspace_settings')
        .update(patch)
        .eq('workspace_id', activeWorkspaceId)
        .then(({ error }) => error && console.error('[Console] Error guardando config de escenario:', error))
    },
    [activeWorkspaceId],
  )

  const setAssets = useCallback((assets: { logoUrl: string | null; announcementUrl: string | null }) => {
    setLogoUrl(assets.logoUrl)
    setAnnouncementUrl(assets.announcementUrl)
    // Si el logo/anuncio está al aire, las pantallas cambian a la imagen nueva al instante.
    const current = outputModeRef.current
    if (current === 'logo' || current === 'announcement') {
      const data = current === 'logo' ? { logoUrl: assets.logoUrl } : { announcementUrl: assets.announcementUrl }
      broadcasterRef.current?.sendDisplayMode(current, data)
      bridgeRef.current?.sendDisplayMode(current, data)
    }
  }, [])

  const toggleClock = useCallback(() => {
    setClockOn(!clockOn)
    saveStageConfig({ stage_show_time: !clockOn })
  }, [clockOn, saveStageConfig])

  const toggleStageMessages = useCallback(() => {
    setStageShowMessage(!stageShowMessage)
    saveStageConfig({ stage_show_message: !stageShowMessage })
  }, [stageShowMessage, saveStageConfig])

  const screensCount = useMemo(() => (connected ? screens.length : 0), [connected, screens])

  return {
    mode,
    activeButton,
    transitionType,
    clockOn,
    currentTime,
    stageMessage,
    verseText,
    verseLoading,
    bibleFontSize,
    logoUrl,
    announcementUrl,
    connected,
    screens,
    screensCount,
    ndiAvailable: nativeState?.ndiAvailable,
    nativeVersion: nativeState?.version,
    projectSlide,
    pressMode,
    cycleTransition,
    sendStageMessage,
    clearStageMessage,
    toggleClock,
    stageShowMessage,
    toggleStageMessages,
    setAssets,
  }
}
