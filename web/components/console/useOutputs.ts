'use client'

/**
 * useOutputs — estado de la hoja «Salidas».
 *
 * Con la app nativa (Lumen Display, ws://localhost:9877):
 *   - pantallas detectadas → asignar a Principal/Escenario (assign-screen) o cerrar (close-screen)
 *   - señales NDI (ndi-config): nombre + Letras/Fondo/Logo, encendidas/apagadas
 * Sin la app: ventanas del navegador en cada monitor (Window Management API), igual que el panel anterior.
 *
 * Las claves de localStorage son las mismas que usaba ScreenSelector, así la configuración se comparte.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { getGlobalBridge, type LumenScreen, type NdiOutput } from '@/lib/lumen-bridge'

export type Role = 'main' | 'stage'

export interface NdiSignal extends NdiOutput {
  /** Apagada = se conserva la configuración pero no se envía al nativo. */
  enabled: boolean
}

export interface BrowserScreen {
  id: number
  label: string
  width: number
  height: number
  isPrimary: boolean
  /** Monitor donde está abierta la consola: no se puede usar como salida. */
  isOperator: boolean
  availLeft: number
  availTop: number
}

type BrowserState = 'idle' | 'loading' | 'ready' | 'unsupported' | 'denied'

const NATIVE_ASSIGN_KEY = 'displayLumen-screenAssignments'
const NDI_KEY = 'lumen-ndiOutputs'
const BROWSER_ASSIGN_KEY = 'screenAssignments'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* preferencia local */
  }
}

export function useOutputs(connected: boolean, nativeScreens: LumenScreen[]) {
  // ── Nativo: asignaciones de pantallas ─────────────────────────────────────
  const [assignments, setAssignments] = useState<Record<string, Role | 'none'>>(() =>
    typeof window === 'undefined' ? {} : readJson(NATIVE_ASSIGN_KEY, {}),
  )
  const wasConnected = useRef(connected)

  useEffect(() => {
    // Al reconectar, el nativo arranca sin ventanas abiertas: las asignaciones previas ya no aplican.
    if (connected && !wasConnected.current) {
      setAssignments({})
      writeJson(NATIVE_ASSIGN_KEY, {})
    }
    wasConnected.current = connected
  }, [connected])

  const assign = useCallback((screenId: string, role: Role | 'none') => {
    const bridge = getGlobalBridge()
    if (role === 'none') bridge?.closeScreen(screenId)
    else bridge?.assignScreen(screenId, role)
    setAssignments((prev) => {
      const next = { ...prev, [screenId]: role }
      writeJson(NATIVE_ASSIGN_KEY, next)
      return next
    })
  }, [])

  const roleOf = useCallback((screenId: string): Role | 'none' => assignments[screenId] ?? 'none', [assignments])

  // ── Nativo: señales NDI ─────────────────────────────────────────────────
  const [ndi, setNdi] = useState<NdiSignal[]>(() =>
    typeof window === 'undefined'
      ? []
      : readJson<Partial<NdiSignal>[]>(NDI_KEY, []).map((o) => ({ ...(o as NdiSignal), enabled: o.enabled ?? true })),
  )

  const sendNdi = useCallback((signals: NdiSignal[]) => {
    getGlobalBridge()?.sendNdiConfig(
      signals
        .filter((s) => s.enabled && s.name.trim())
        .map(({ id, name, sendLyrics, sendBackground, sendLogo }) => ({ id, name: name.trim(), sendLyrics, sendBackground, sendLogo })),
    )
  }, [])

  // Al (re)conectar, el nativo necesita la configuración NDI vigente.
  useEffect(() => {
    if (connected) sendNdi(ndi)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected])

  const updateNdi = useCallback(
    (next: NdiSignal[]) => {
      setNdi(next)
      writeJson(NDI_KEY, next)
      sendNdi(next)
    },
    [sendNdi],
  )

  const addNdi = useCallback(() => {
    updateNdi([
      ...ndi,
      { id: crypto.randomUUID(), name: `Lumen-Salida-${ndi.length + 1}`, sendLyrics: true, sendBackground: false, sendLogo: false, enabled: true },
    ])
  }, [ndi, updateNdi])

  const patchNdi = useCallback(
    (id: string, patch: Partial<NdiSignal>) => updateNdi(ndi.map((o) => (o.id === id ? { ...o, ...patch } : o))),
    [ndi, updateNdi],
  )

  const removeNdi = useCallback((id: string) => updateNdi(ndi.filter((o) => o.id !== id)), [ndi, updateNdi])

  // ── Navegador: ventanas en otros monitores ──────────────────────────────
  const [browserState, setBrowserState] = useState<BrowserState>('idle')
  const [browserScreens, setBrowserScreens] = useState<BrowserScreen[]>([])
  const [browserAssign, setBrowserAssign] = useState<Record<number, Role | 'none'>>(() =>
    typeof window === 'undefined' ? {} : readJson(BROWSER_ASSIGN_KEY, {}),
  )

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const screenDetailsRef = useRef<any>(null)

  /** Relee los monitores; marca el que tiene la ventana de la consola (no se puede proyectar ahí). */
  const readScreens = useCallback(() => {
    const details = screenDetailsRef.current
    if (!details) return
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list: BrowserScreen[] = details.screens.map((sc: any, i: number) => ({
      id: i,
      label: sc.label || `Pantalla ${i + 1}`,
      // Algunos monitores reportan width/height en 0; availWidth/availHeight sirven de respaldo.
      width: Math.round(sc.width || sc.availWidth || 0),
      height: Math.round(sc.height || sc.availHeight || 0),
      isPrimary: !!sc.isPrimary,
      isOperator: sc === details.currentScreen,
      availLeft: Math.round(sc.availLeft),
      availTop: Math.round(sc.availTop),
    }))
    setBrowserScreens(list)
  }, [])

  const detectBrowserScreens = useCallback(async () => {
    if (typeof window === 'undefined' || !('getScreenDetails' in window)) {
      setBrowserState('unsupported')
      return
    }
    setBrowserState('loading')
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const details = await (window as any).getScreenDetails()
      if (screenDetailsRef.current !== details) {
        screenDetailsRef.current?.removeEventListener('currentscreenchange', readScreens)
        screenDetailsRef.current?.removeEventListener('screenschange', readScreens)
        screenDetailsRef.current = details
        // Si la consola se mueve de monitor o se conecta/desconecta uno, la lista se actualiza sola.
        details.addEventListener('currentscreenchange', readScreens)
        details.addEventListener('screenschange', readScreens)
      }
      readScreens()
      setBrowserState('ready')
    } catch (err) {
      setBrowserState(err instanceof Error && err.name === 'NotAllowedError' ? 'denied' : 'unsupported')
    }
  }, [readScreens])

  useEffect(
    () => () => {
      screenDetailsRef.current?.removeEventListener('currentscreenchange', readScreens)
      screenDetailsRef.current?.removeEventListener('screenschange', readScreens)
    },
    [readScreens],
  )

  const assignBrowser = useCallback((screenId: number, role: Role | 'none') => {
    setBrowserAssign((prev) => {
      const next = { ...prev, [screenId]: role }
      writeJson(BROWSER_ASSIGN_KEY, next)
      return next
    })
  }, [])

  /** Abre una ventana por pantalla asignada. Devuelve cuántas se abrieron. */
  const openBrowserWindows = useCallback((): number => {
    let opened = 0
    for (const sc of browserScreens) {
      if (sc.isOperator) continue
      const role = browserAssign[sc.id]
      if (!role || role === 'none') continue
      const url = role === 'main' ? '/live-output/main' : '/live-output/stage'
      const features = `left=${sc.availLeft},top=${sc.availTop},width=${sc.width},height=${sc.height},fullscreen=yes`
      const win = window.open(url, `LiveOutput_${role}_${sc.id}`, features)
      if (win) {
        opened++
        win.addEventListener('load', () => {
          win.document.documentElement.requestFullscreen?.().catch(() => {})
        })
      }
    }
    return opened
  }, [browserScreens, browserAssign])

  /** Abre una ventana suelta (sin elegir monitor) — útil con un solo monitor o sin permisos. */
  const openWindow = useCallback((role: Role) => {
    window.open(role === 'main' ? '/live-output/main' : '/live-output/stage', `LiveOutput_${role}`, 'width=1280,height=720')
  }, [])

  // ── Resumen para el chip de la barra superior ───────────────────────────
  const nativeAssigned = nativeScreens.filter((s) => (assignments[s.id] ?? 'none') !== 'none')
  const screensActive = connected ? nativeAssigned.length : 0
  const ndiActive = connected ? ndi.filter((s) => s.enabled).length : 0
  const mainActive = connected ? nativeAssigned.filter((s) => assignments[s.id] === 'main').length : 0
  const stageActive = connected ? nativeAssigned.filter((s) => assignments[s.id] === 'stage').length : 0

  return {
    // nativo
    roleOf,
    assign,
    ndi,
    addNdi,
    patchNdi,
    removeNdi,
    // navegador
    browserState,
    browserScreens,
    browserAssign,
    detectBrowserScreens,
    assignBrowser,
    openBrowserWindows,
    openWindow,
    // resumen
    screensActive,
    ndiActive,
    mainActive,
    stageActive,
  }
}

export type OutputsApi = ReturnType<typeof useOutputs>
