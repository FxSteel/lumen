'use client'

/**
 * EscenaConsole — consola de operador Lumen (diseño «Nova Consola», design system Nocturne).
 *
 * Contenedor de la barra superior y de las vistas:
 *   - Escena: escena activa (setlist) + previews Escenario/Público + modos + diapositivas.
 *   - Canciones: biblioteca (crear, editar, eliminar, agregar a la escena).
 * Overlays: búsqueda ⌘K, hoja «Salidas», editor de canción, Configuración, confirmaciones y avisos.
 *
 * Atajos (fuera de campos de texto): Espacio/→/↓ siguiente · ←/↑ anterior · 1–9 salto ·
 * ⌘K o / buscar · ⌘L ⌘A ⌘C ⌘B modos · Esc cierra.
 *
 * La salida en vivo la maneja useConsoleOutput (broadcast + bridge nativo), igual que antes.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Song, SongSlide, useAppStore } from '@/lib/store'
import { useWorkspace } from '@/lib/workspace-provider'
import { db } from '@/lib/db/client'
import { getSlideTypeDisplayName } from '@/lib/bible-slides'
import { useConsoleOutput, resolveSlideFontWeight, type ModeButton } from './useConsoleOutput'
import { useScenes } from './useScenes'
import { useSongLibrary } from './useSongLibrary'
import { useOutputs } from './useOutputs'
import UserMenu from './UserMenu'
import { LumenLogo } from '@/components/brand/LumenMark'
import SceneAside from './SceneAside'
import LibraryView from './LibraryView'
import SearchPalette from './SearchPalette'
import OutputsSheet from './OutputsSheet'
import SongEditor, { type SongEditorTarget } from './SongEditor'
import SettingsDialog, { type SettingsSection } from './SettingsDialog'
import { ACCENT, AMBER, MUTE, RED, REDT, STAGE_BG, tint } from './tokens'
import {
  ListOrdered,
  Music,
  BookOpen,
  Image as ImageIcon,
  Search,
  Monitor,
  ChevronLeft,
  Sparkles,
  Megaphone,
  Eraser,
  Square,
  MessageSquareText,
  Send,
  Clock,
  Mic,
  Pencil,
  Check,
} from 'lucide-react'

export type ConsoleTab = 'escena' | 'canciones' | 'bible' | 'multimedia'

interface EscenaConsoleProps {
  songs: Song[]
  slides: SongSlide[]
  slidesLoading: boolean
  selectedSong: Song | null
  onSelectSong: (song: Song | null) => void
  activeTab: ConsoleTab
  onTabChange: (tab: ConsoleTab) => void
  /** Canción creada o editada (con sus diapositivas guardadas). */
  onSongSaved: (song: Song, slides: SongSlide[], isNew: boolean) => void
  onSongDeleted: (songId: string) => void
}

function slideDisplayText(slide: SongSlide, verseText: string): string {
  if (slide.type === 'bible_verse') {
    return verseText || slide.label || 'Versículo'
  }
  return slide.content || ''
}

function slideRefLine(slide: SongSlide): string {
  return slide.label || 'Referencia'
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName?.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable
}

type Confirm = { title: string; body: string; action: string; run: () => Promise<void> } | null

export default function EscenaConsole({
  songs,
  slides,
  slidesLoading,
  selectedSong,
  onSelectSong,
  activeTab,
  onTabChange,
  onSongSaved,
  onSongDeleted,
}: EscenaConsoleProps) {
  const { activeWorkspaceId } = useWorkspace()
  const { currentSlideId } = useAppStore()
  const out = useConsoleOutput(selectedSong, slides)
  const library = useSongLibrary(songs)
  const outputs = useOutputs(out.connected, out.screens)

  const [msg, setMsg] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editor, setEditor] = useState<SongEditorTarget | null>(null)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [settings, setSettings] = useState<SettingsSection | null>(null)
  const [toast, setToast] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Al avanzar a la siguiente canción de la escena, proyectar su 1ª diapositiva cuando carguen.
  const pendingFirstSlideFor = useRef<string | null>(null)

  const notify = useCallback((text: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(text)
    toastTimer.current = setTimeout(() => setToast(''), 1800)
  }, [])

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
  }, [])

  const scenes = useScenes(activeWorkspaceId, notify)

  const songsById = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs])
  const sceneUsage = useMemo(() => {
    const usage: Record<string, Set<string>> = {}
    for (const it of scenes.allItems) (usage[it.song_id] ??= new Set()).add(it.scene_id)
    return Object.fromEntries(Object.entries(usage).map(([id, set]) => [id, set.size]))
  }, [scenes.allItems])
  const inActiveScene = useCallback((songId: string) => scenes.items.some((it) => it.song_id === songId), [scenes.items])

  // ── Contenido proyectado (fuente de verdad = store + modo) ──────────────────
  const currentSlide = currentSlideId ? slides.find((s) => s.id === currentSlideId) ?? null : null
  const projected = out.mode === 'slide' ? currentSlide : null
  const isBibleProjected = !!projected && projected.type === 'bible_verse'
  const progText = projected ? slideDisplayText(projected, out.verseText) : ''
  const progRef = projected && isBibleProjected ? slideRefLine(projected) : ''

  const currentIdx = currentSlide ? slides.findIndex((s) => s.id === currentSlide.id) : -1
  const nextSlide = currentIdx >= 0 && currentIdx + 1 < slides.length ? slides[currentIdx + 1] : null
  const showNext = out.mode === 'slide' && !!nextSlide && !isBibleProjected
  // Canción que está al aire (para el punto rojo del setlist).
  const liveSongId = projected ? projected.song_id : null
  const modeImage = out.mode === 'logo' ? out.logoUrl : out.mode === 'announcement' ? out.announcementUrl : null
  const liveText = out.mode === 'slide' && projected ? progText : out.mode === 'logo' ? '[ logo ]' : out.mode === 'announcement' ? '[ anuncio ]' : ''

  // ── Navegación en vivo ──────────────────────────────────────────────────────
  const openSong = useCallback(
    (songId: string) => {
      const song = songsById.get(songId)
      if (song) onSelectSong(song)
      if (activeTab !== 'escena') onTabChange('escena')
    },
    [songsById, onSelectSong, activeTab, onTabChange],
  )

  useEffect(() => {
    const pending = pendingFirstSlideFor.current
    if (pending && !slidesLoading && selectedSong?.id === pending && slides[0]?.song_id === pending) {
      pendingFirstSlideFor.current = null
      out.projectSlide(slides[0].id)
    }
  }, [slides, slidesLoading, selectedSong, out])

  const goNext = useCallback(() => {
    if (!selectedSong || slidesLoading) return
    if (currentIdx < 0) {
      if (slides[0]) out.projectSlide(slides[0].id)
      return
    }
    if (currentIdx + 1 < slides.length) {
      out.projectSlide(slides[currentIdx + 1].id)
      return
    }
    // Fin de la canción → siguiente elemento de la escena.
    const pos = scenes.items.findIndex((it) => it.song_id === selectedSong.id)
    const nextItem = pos >= 0 ? scenes.items[pos + 1] : undefined
    const nextSong = nextItem ? songsById.get(nextItem.song_id) : undefined
    if (!nextSong) {
      notify('Fin de la escena')
      return
    }
    pendingFirstSlideFor.current = nextSong.id
    onSelectSong(nextSong)
  }, [selectedSong, slidesLoading, currentIdx, slides, out, scenes.items, songsById, onSelectSong, notify])

  const goBack = useCallback(() => {
    if (currentIdx > 0) out.projectSlide(slides[currentIdx - 1].id)
  }, [currentIdx, slides, out])

  const overlayOpen = searchOpen || sheetOpen || !!editor || !!confirm || !!settings

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (mod && !e.shiftKey && !e.altKey && key === 'k') {
        e.preventDefault()
        setSheetOpen(false)
        setSearchOpen(true)
        return
      }
      if (e.key === 'Escape') {
        setSearchOpen(false)
        setSheetOpen(false)
        return
      }
      if (overlayOpen || isTypingTarget(e.target)) return
      if (mod) {
        if (e.shiftKey || e.altKey) return
        const modes: Record<string, ModeButton> = { l: 'logo', a: 'announcement', c: 'clear', b: 'black' }
        // Con texto seleccionado, ⌘C sigue copiando.
        if (key === 'c' && window.getSelection()?.toString()) return
        if (modes[key]) {
          e.preventDefault()
          out.pressMode(modes[key])
        }
        return
      }
      if (e.altKey) return
      if (activeTab !== 'escena') return
      if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault()
        goNext()
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault()
        goBack()
      } else if (/^[1-9]$/.test(e.key)) {
        const slide = slides[Number(e.key) - 1]
        if (slide) out.projectSlide(slide.id)
      } else if (e.key === '/') {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [overlayOpen, activeTab, goNext, goBack, slides, out])

  // ── Acciones de biblioteca / escena ─────────────────────────────────────────
  const addToScene = useCallback(
    async (song: Song) => {
      if (!scenes.activeScene) {
        notify('Crea una escena primero')
        return false
      }
      if (inActiveScene(song.id)) {
        notify(`Ya está en «${scenes.activeScene.name}»`)
        return true
      }
      const added = await scenes.addSong(song.id)
      if (added) notify(`Agregada a «${scenes.activeScene.name}»`)
      return !!added
    },
    [scenes, inActiveScene, notify],
  )

  const pickFromSearch = useCallback(
    async (song: Song) => {
      setSearchOpen(false)
      if (scenes.activeScene && !inActiveScene(song.id)) await addToScene(song)
      openSong(song.id)
    },
    [scenes.activeScene, inActiveScene, addToScene, openSong],
  )

  const requestDeleteSong = useCallback(
    (song: Song) => {
      const uses = sceneUsage[song.id] ?? 0
      setConfirm({
        title: `¿Eliminar «${song.title}»?`,
        body: uses
          ? `Está en ${uses} ${uses === 1 ? 'escena' : 'escenas'}; también se quitará de ahí. Esta acción no se puede deshacer.`
          : 'Se borrará de la biblioteca. Esta acción no se puede deshacer.',
        action: 'Eliminar',
        run: async () => {
          const { error } = await db.from('songs').delete().eq('id', song.id)
          if (error) {
            notify(`No se pudo eliminar: ${error.message}`)
            return
          }
          scenes.forgetSong(song.id)
          onSongDeleted(song.id)
          setEditor(null)
          notify(`«${song.title}» eliminada`)
        },
      })
    },
    [sceneUsage, scenes, onSongDeleted, notify],
  )

  const requestDeleteScene = useCallback(
    (sceneId: string) => {
      const scene = scenes.scenes.find((s) => s.id === sceneId)
      if (!scene) return
      setConfirm({
        title: `¿Eliminar la escena «${scene.name}»?`,
        body: 'Se borra solo la escena; las canciones siguen en la biblioteca.',
        action: 'Eliminar',
        run: async () => {
          if (await scenes.deleteScene(sceneId)) notify(`Escena «${scene.name}» eliminada`)
        },
      })
    },
    [scenes, notify],
  )

  const handleSaved = useCallback(
    (song: Song, saved: SongSlide[], isNew: boolean) => {
      setEditor(null)
      onSongSaved(song, saved, isNew)
      library.refresh()
      notify(isNew ? 'Canción creada' : 'Canción actualizada')
    },
    [onSongSaved, library, notify],
  )

  // ── Etiquetas ───────────────────────────────────────────────────────────────
  const outSummary = out.connected
    ? `${outputs.screensActive} ${outputs.screensActive === 1 ? 'pantalla' : 'pantallas'} · ${outputs.ndiActive ? `${outputs.ndiActive} NDI` : 'NDI off'}`
    : 'Sin Lumen Display'
  const screenCount = (n: number) => (out.connected ? `${n} ${n === 1 ? 'pantalla' : 'pantallas'}` : '')

  const tabs: { id: ConsoleTab; n: string; icon: ReactNode }[] = [
    { id: 'escena', n: 'Escena', icon: <ListOrdered size={14} /> },
    { id: 'canciones', n: 'Canciones', icon: <Music size={14} /> },
    { id: 'bible', n: 'Biblia', icon: <BookOpen size={14} /> },
    { id: 'multimedia', n: 'Multimedia', icon: <ImageIcon size={14} /> },
  ]

  const modeButtons: { n: string; icon: ReactNode; k: string; m: ModeButton }[] = [
    { n: 'Logo', icon: <Sparkles size={16} />, k: '⌘L', m: 'logo' },
    { n: 'Anuncio', icon: <Megaphone size={16} />, k: '⌘A', m: 'announcement' },
    { n: 'Limpiar', icon: <Eraser size={16} />, k: '⌘C', m: 'clear' },
    { n: 'Negro', icon: <Square size={16} />, k: '⌘B', m: 'black' },
  ]

  const transLabel = useMemo(() => {
    switch (out.transitionType) {
      case 'fade':
        return { name: 'Fundido', dur: ' 0,4 s' }
      case 'fade-slow':
        return { name: 'Fundido lento', dur: ' 1,2 s' }
      default:
        return { name: 'Corte', dur: ' 0 s' }
    }
  }, [out.transitionType])

  const viewTitle = selectedSong
    ? selectedSong.title
    : scenes.activeScene && scenes.items.length
    ? 'Selecciona una canción'
    : 'Escena vacía'
  const viewTags: string[] = selectedSong
    ? [selectedSong.tonality ? `Tono ${selectedSong.tonality}` : selectedSong.author || '—', `${slides.length} diapositivas`]
    : []

  const handleSend = () => {
    if (!msg.trim()) return
    out.sendStageMessage(msg)
    setMsg('')
    notify('Mensaje en pantallas de escenario')
  }

  return (
    <div
      className="nocturne"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minWidth: 900,
        minHeight: 560,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--color-bg)',
        color: 'var(--color-text)',
        fontFamily: 'var(--font-body)',
        userSelect: 'none',
      }}
    >
      {/* ═══ Barra superior ═══ */}
      <div
        style={{
          height: 48,
          flex: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '0 16px',
          borderBottom: '1px solid var(--color-divider)',
        }}
      >
        <LumenLogo size={15} />
        <div style={{ display: 'flex', gap: 2, fontSize: 13 }}>
          {tabs.map((tb) => {
            const active = tb.id === activeTab
            return (
              <div
                key={tb.id}
                className="hov"
                onClick={() => onTabChange(tb.id)}
                style={{
                  padding: '5px 10px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  color: active ? AMBER : 'var(--color-text)',
                  background: active ? tint('var(--amber)') : 'transparent',
                }}
              >
                {tb.icon}
                {tb.n}
              </div>
            )
          })}
        </div>
        <div style={{ flex: 1 }} />
        <div
          className="hov-border"
          onClick={() => {
            setSheetOpen(false)
            setSearchOpen(true)
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            height: 32,
            width: 'clamp(160px, 22vw, 280px)',
            minWidth: 0,
            padding: '0 10px',
            border: '1px solid var(--color-divider)',
            borderRadius: 8,
            background: 'var(--color-surface)',
            fontSize: 13,
            cursor: 'text',
            color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
          }}
        >
          <Search size={14} />
          <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            Buscar canción o letra…
          </span>
          <span style={{ marginLeft: 'auto', fontSize: 11, border: '1px solid var(--color-divider)', borderRadius: 4, padding: '0 5px' }}>
            ⌘K
          </span>
        </div>
        <div
          className="hov"
          onClick={() => {
            setSearchOpen(false)
            setSheetOpen(true)
          }}
          style={{
            flex: 'none',
            whiteSpace: 'nowrap',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12.5,
            padding: '0 11px',
            height: 32,
            borderRadius: 8,
            border: '1px solid var(--color-divider)',
            cursor: 'pointer',
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: out.connected ? 'var(--ok)' : MUTE }} />
          <Monitor size={14} />
          {outSummary}
          <ChevronLeft size={11} style={{ opacity: 0.6 }} />
        </div>
        <UserMenu onOpenSettings={setSettings} />
      </div>

      {activeTab === 'canciones' ? (
        <LibraryView
          songs={songs}
          summaries={library.summaries}
          sceneUsage={sceneUsage}
          inActiveScene={inActiveScene}
          activeSceneName={scenes.activeScene?.name ?? null}
          onAddToScene={addToScene}
          onEdit={(song) => setEditor({ song })}
          onDelete={requestDeleteSong}
          onNewSong={(title) => setEditor({ song: null, initialTitle: title })}
        />
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'clamp(200px, 18vw, 240px) minmax(0, 1fr)' }}>
          <SceneAside
            scenes={scenes}
            songsById={songsById}
            selectedSongId={selectedSong?.id ?? null}
            liveSongId={liveSongId}
            onOpenSong={openSong}
            onOpenSearch={() => setSearchOpen(true)}
            onRequestDeleteScene={requestDeleteScene}
            notify={notify}
          />

          <main style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, minWidth: 0, minHeight: 0 }}>
            {/* Fila superior: Escenario · Público · Modos */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) clamp(112px, 9vw, 120px)',
                gap: 12,
                alignItems: 'stretch',
                flex: 'none',
              }}
            >
              {/* Escenario (stage) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11,
                    letterSpacing: '.08em',
                    textTransform: 'uppercase',
                    color: 'color-mix(in srgb, var(--color-text) 78%, transparent)',
                  }}
                >
                  <Mic size={13} style={{ color: ACCENT }} />
                  Escenario
                  <span style={{ flex: 'none', whiteSpace: 'nowrap', letterSpacing: 0, textTransform: 'none', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>
                    {screenCount(outputs.stageActive)}
                  </span>
                </div>
                <div
                  style={{
                    aspectRatio: '16 / 9',
                    containerType: 'inline-size',
                    borderRadius: 8,
                    background: STAGE_BG,
                    color: '#ecebf3',
                    display: 'flex',
                    flexDirection: 'column',
                    padding: 'clamp(6px, 2.6cqw, 12px) clamp(10px, 3.4cqw, 16px)',
                    gap: 'clamp(2px, 1.2cqw, 6px)',
                    overflow: 'hidden',
                    boxShadow: '0 0 0 1px color-mix(in srgb, var(--color-text) 16%, transparent)',
                  } as CSSProperties}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, fontSize: 'clamp(9px, 2.4cqw, 11px)', color: '#a9a8b8' }}>
                    {out.clockOn && (
                      <span style={{ fontSize: 'clamp(12px, 4.6cqw, 20px)', color: '#ecebf3', fontVariantNumeric: 'tabular-nums' }}>
                        {out.currentTime}
                      </span>
                    )}
                  </div>
                  {out.stageMessage && (
                    <div
                      style={{
                        flex: 'none',
                        padding: 'clamp(3px, 1cqw, 8px) clamp(6px, 2cqw, 14px)',
                        borderRadius: 'clamp(4px, 1cqw, 8px)',
                        background: '#b5abfc',
                        color: '#161826',
                        textAlign: 'center',
                        fontSize: 'clamp(9.5px, 3.4cqw, 22px)',
                        fontWeight: 700,
                        lineHeight: 1.2,
                        whiteSpace: 'pre-line',
                        overflow: 'hidden',
                        maxHeight: '32%',
                      }}
                    >
                      {out.stageMessage}
                    </div>
                  )}
                  <div
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: 'grid',
                      gridTemplateRows: showNext ? '1.2fr 1fr' : '1fr',
                      gap: 'clamp(3px, 1.4cqw, 8px)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: showNext ? 'flex-end' : 'center',
                        alignItems: 'center',
                        textAlign: 'center',
                        fontSize: isBibleProjected ? 'clamp(10px, 3.8cqw, 21px)' : 'clamp(11px, 4.4cqw, 21px)',
                        fontWeight: projected ? resolveSlideFontWeight(projected) : 600,
                        lineHeight: 1.3,
                        whiteSpace: 'pre-line',
                        color: projected ? '#ecebf3' : '#6d6e80',
                      }}
                    >
                      <div style={{ textWrap: 'balance', padding: `0 ${isBibleProjected ? '4.5cqw' : '0'}` } as CSSProperties}>
                        {out.mode === 'clear' || !projected
                          ? ''
                          : out.verseLoading && isBibleProjected
                          ? 'Cargando…'
                          : progText}
                      </div>
                      {isBibleProjected && progRef && (
                        <div style={{ marginTop: '1.6cqw', fontSize: 'clamp(8px, 1.9cqw, 13px)', fontWeight: 400, color: '#c9c8d4' }}>
                          {progRef}
                        </div>
                      )}
                    </div>
                    {showNext && nextSlide && (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 'clamp(1px, .6cqw, 3px)',
                          paddingTop: 'clamp(3px, 1.4cqw, 8px)',
                          borderTop: '1px solid #262838',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: 'clamp(8px, 2.2cqw, 10px)', letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--gold)' }}>
                          Sigue · {getSlideTypeDisplayName(nextSlide.type)}
                        </div>
                        <div style={{ fontSize: 'clamp(9.5px, 3.2cqw, 15px)', fontWeight: 600, lineHeight: 1.25, whiteSpace: 'pre-line', color: '#9d9cae' }}>
                          {slideDisplayText(nextSlide, '')}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Público (main) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11,
                    letterSpacing: '.08em',
                    textTransform: 'uppercase',
                    color: 'oklch(0.78 0.14 25)',
                  }}
                >
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: RED }} />
                  Público
                  <span style={{ flex: 'none', whiteSpace: 'nowrap', letterSpacing: 0, textTransform: 'none', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>
                    {screenCount(outputs.mainActive)}
                  </span>
                </div>
                <div
                  style={{
                    aspectRatio: '16 / 9',
                    containerType: 'inline-size',
                    borderRadius: 8,
                    background: STAGE_BG,
                    color: '#f1f0f6',
                    display: 'grid',
                    placeItems: 'center',
                    textAlign: 'center',
                    overflow: 'hidden',
                    boxShadow: `0 0 0 2px ${RED}`,
                    position: 'relative',
                  } as CSSProperties}
                >
                  {out.mode === 'slide' && projected ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.6cqw', padding: '0 6cqw' } as CSSProperties}>
                      <div
                        style={{
                          fontSize: isBibleProjected ? 'clamp(10px, 3.8cqw, 21px)' : 'clamp(12px, 4.8cqw, 24px)',
                          fontWeight: isBibleProjected ? 500 : 600,
                          lineHeight: 1.3,
                          whiteSpace: 'pre-line',
                          textWrap: 'balance',
                        } as CSSProperties}
                      >
                        {out.verseLoading && isBibleProjected ? 'Cargando…' : progText}
                      </div>
                      {isBibleProjected && progRef && (
                        <div style={{ fontSize: 'clamp(8px, 1.9cqw, 13px)', fontWeight: 400, color: '#c9c8d4' }}>{progRef}</div>
                      )}
                    </div>
                  ) : out.mode === 'logo' || out.mode === 'announcement' ? (
                    modeImage ? (
                      // Igual que /live-output/main: imagen completa al 90 % del área.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={modeImage}
                        alt={out.mode === 'logo' ? 'Logo' : 'Anuncio'}
                        style={{ position: 'absolute', inset: '5%', width: '90%', height: '90%', objectFit: 'contain' }}
                      />
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, fontSize: 12, color: '#a9a8b8', textAlign: 'center', padding: '0 8%' }}>
                        {out.mode === 'logo' ? 'Sin logo configurado' : 'Sin anuncio configurado'}
                        <span onClick={() => setSettings('workspace')} style={{ color: ACCENT, cursor: 'pointer' }}>
                          Subir en Configuración
                        </span>
                      </div>
                    )
                  ) : (
                    <div style={{ font: '11px ui-monospace, Menlo, monospace', color: '#5b5c6c' }}>limpio</div>
                  )}
                </div>
              </div>

              {/* Columna de modos + transición */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 20 }}>
                {modeButtons.map((k) => {
                  const active = out.activeButton === k.m
                  return (
                    <div
                      key={k.m}
                      onClick={() => out.pressMode(k.m)}
                      style={{
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '0 8px',
                        whiteSpace: 'nowrap',
                        borderRadius: 8,
                        cursor: 'pointer',
                        border: `1px solid ${active ? RED : 'var(--color-divider)'}`,
                        color: active ? REDT : 'var(--color-text)',
                        background: active ? tint(RED) : 'transparent',
                        fontSize: 12.5,
                      }}
                    >
                      {k.icon}
                      <span style={{ flex: 1 }}>{k.n}</span>
                      <span style={{ fontSize: 10, opacity: 0.7 }}>{k.k}</span>
                    </div>
                  )
                })}
                <div
                  onClick={out.cycleTransition}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '4px 0',
                    borderRadius: 8,
                    cursor: 'pointer',
                    fontSize: 10.5,
                    lineHeight: 1.35,
                    textAlign: 'center',
                    border: '1px dashed var(--color-divider)',
                    color: 'color-mix(in srgb, var(--color-text) 65%, transparent)',
                  }}
                >
                  <span style={{ color: 'var(--color-text)' }}>{transLabel.name}</span>
                  {transLabel.dur}
                </div>
              </div>
            </div>

            {/* Título de la vista + tags */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 'none', marginTop: 2 }}>
              <div className="font-heading" style={{ minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 20, fontWeight: 600 }}>
                {viewTitle}
              </div>
              {viewTags.map((vt) => (
                <span
                  key={vt}
                  style={{ flex: 'none', whiteSpace: 'nowrap', fontSize: 11, padding: '3px 9px', borderRadius: 6, background: 'color-mix(in srgb, var(--color-text) 10%, transparent)' }}
                >
                  {vt}
                </span>
              ))}
              {selectedSong && (
                <div
                  className="hov"
                  onClick={() => setEditor({ song: selectedSong })}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, padding: '3px 9px', borderRadius: 8, border: '1px solid var(--color-divider)', cursor: 'pointer' }}
                >
                  <Pencil size={13} />
                  Editar
                </div>
              )}
              {selectedSong && scenes.activeScene && !inActiveScene(selectedSong.id) && (
                <div
                  className="hov-accent"
                  onClick={() => addToScene(selectedSong)}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, padding: '3px 9px', borderRadius: 8, border: '1px solid var(--color-accent)', color: ACCENT, cursor: 'pointer' }}
                >
                  Agregar a escena
                </div>
              )}
            </div>

            {/* Grid de diapositivas */}
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto', margin: '0 -4px', padding: 4 }}>
              {slidesLoading ? (
                <div style={{ padding: 24, fontSize: 13, color: MUTE }}>Cargando diapositivas…</div>
              ) : !selectedSong ? (
                <div style={{ padding: 24, fontSize: 13, color: MUTE }}>
                  {scenes.activeScene
                    ? 'Selecciona una canción de la escena, o busca una con ⌘K.'
                    : 'Crea una escena desde el menú «Escena» para armar el orden de la reunión.'}
                </div>
              ) : slides.length === 0 ? (
                <div style={{ padding: 24, fontSize: 13, color: MUTE }}>
                  Esta canción aún no tiene diapositivas.{' '}
                  <span onClick={() => setEditor({ song: selectedSong })} style={{ color: ACCENT, cursor: 'pointer' }}>
                    Escribir la letra
                  </span>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}>
                  {slides.map((s, i) => {
                    const isP = s.id === currentSlideId && out.mode === 'slide'
                    const isNext = !isP && (currentIdx < 0 ? i === 0 : i === currentIdx + 1)
                    const isBible = s.type === 'bible_verse'
                    const cardText = isBible ? s.label || 'Versículo' : s.content
                    const label = s.label || getSlideTypeDisplayName(s.type)
                    return (
                      <div
                        key={s.id}
                        className="hov-ring"
                        onClick={() => out.projectSlide(s.id)}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                          padding: 6,
                          borderRadius: 10,
                          cursor: 'pointer',
                          background: isP ? tint(RED) : 'var(--color-surface)',
                        }}
                      >
                        <div
                          style={{
                            aspectRatio: '16 / 9',
                            borderRadius: 6,
                            background: STAGE_BG,
                            color: '#ecebf3',
                            display: 'grid',
                            placeItems: 'center',
                            textAlign: 'center',
                            padding: 8,
                            fontSize: 12,
                            fontWeight: 600,
                            lineHeight: 1.35,
                            whiteSpace: 'pre-line',
                            overflow: 'hidden',
                            boxShadow: isP ? `0 0 0 2px ${RED}` : 'none',
                          }}
                        >
                          {cardText}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '0 2px', minWidth: 0 }}>
                          <span style={{ fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{i + 1}</span>
                          <span style={{ color: 'color-mix(in srgb, var(--color-text) 70%, transparent)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {label}
                          </span>
                          <span style={{ marginLeft: 'auto', fontSize: 10, letterSpacing: '.06em', whiteSpace: 'nowrap', color: isP ? REDT : ACCENT }}>
                            {isP ? 'EN VIVO' : isNext ? 'ESPACIO →' : ''}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Barra de mensaje a escenario */}
            <div style={{ display: 'flex', alignItems: 'stretch', gap: 10, fontSize: 13, flex: 'none' }}>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  border: '1px solid var(--color-divider)',
                  borderRadius: 8,
                  background: 'var(--color-surface)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 10px 0',
                    fontSize: 11,
                    letterSpacing: '.06em',
                    textTransform: 'uppercase',
                    color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
                  }}
                >
                  <MessageSquareText size={13} style={{ color: ACCENT }} />
                  Mensaje a escenario
                  <span style={{ marginLeft: 'auto', letterSpacing: 0, textTransform: 'none' }}>⌘↵ envía</span>
                </div>
                <textarea
                  value={msg}
                  onChange={(e) => setMsg(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault()
                      handleSend()
                      ;(e.target as HTMLTextAreaElement).blur()
                    }
                  }}
                  rows={2}
                  placeholder="Ingresa acá el texto para la pantalla Escenario"
                  style={{
                    resize: 'none',
                    border: 0,
                    background: 'transparent',
                    padding: '4px 10px 8px',
                    color: 'var(--color-text)',
                    font: 'inherit',
                    fontSize: 14,
                    lineHeight: 1.4,
                    outline: 'none',
                  }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 'none' }}>
                <div
                  onClick={handleSend}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: '1px solid var(--color-accent)',
                    color: ACCENT,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Send size={15} />
                  Enviar
                </div>
                {out.stageMessage && (
                  <div
                    onClick={out.clearStageMessage}
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid var(--color-divider)',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Quitar
                  </div>
                )}
              </div>
              <div
                onClick={out.toggleClock}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '0 10px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  border: `1px solid ${out.clockOn ? 'var(--color-accent)' : 'var(--color-divider)'}`,
                  color: out.clockOn ? ACCENT : 'var(--color-text)',
                }}
              >
                <Clock size={15} />
                Hora en escenario
              </div>
            </div>
          </main>
        </div>
      )}

      {searchOpen && (
        <SearchPalette
          songs={songs}
          summaries={library.summaries}
          inActiveScene={inActiveScene}
          hasActiveScene={!!scenes.activeScene}
          onPick={pickFromSearch}
          onCreate={(title) => {
            setSearchOpen(false)
            setEditor({ song: null, initialTitle: title })
          }}
          onClose={() => setSearchOpen(false)}
        />
      )}

      <OutputsSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        outputs={outputs}
        connected={out.connected}
        nativeVersion={out.nativeVersion}
        ndiAvailable={out.ndiAvailable}
        nativeScreens={out.screens}
        liveText={liveText}
        clockText={out.currentTime}
        clockOn={out.clockOn}
        stageShowMessage={out.stageShowMessage}
        onToggleClock={out.toggleClock}
        onToggleStageMessages={out.toggleStageMessages}
        notify={notify}
      />

      {editor && activeWorkspaceId && (
        <SongEditor
          key={editor.song?.id ?? 'new'}
          target={editor}
          workspaceId={activeWorkspaceId}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
          onRequestDelete={requestDeleteSong}
        />
      )}

      {settings && (
        <SettingsDialog initialSection={settings} onClose={() => setSettings(null)} notify={notify} onAssetsChanged={out.setAssets} />
      )}

      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}

      {toast && (
        <div
          style={{
            position: 'absolute',
            zIndex: 60,
            bottom: 22,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '9px 14px',
            borderRadius: 8,
            background: 'var(--color-surface)',
            boxShadow: 'var(--shadow-md)',
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Check size={14} style={{ color: ACCENT }} />
          {toast}
        </div>
      )}
    </div>
  )
}

function ConfirmDialog({ confirm, onClose }: { confirm: NonNullable<Confirm>; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <div
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'grid', placeItems: 'center', padding: 24, background: 'color-mix(in srgb, #0b0c14 62%, transparent)' }}
    >
      <div style={{ width: 'min(420px, 100%)', display: 'flex', flexDirection: 'column', gap: 10, padding: 18, borderRadius: 14, background: 'var(--color-surface)', boxShadow: 'var(--shadow-lg)' }}>
        <div className="font-heading" style={{ fontSize: 18, fontWeight: 600 }}>{confirm.title}</div>
        <div style={{ fontSize: 14, lineHeight: 1.5, color: 'color-mix(in srgb, var(--color-text) 80%, transparent)' }}>{confirm.body}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
          <button
            autoFocus
            className="hov"
            onClick={onClose}
            style={{ fontSize: 14, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--color-divider)', background: 'transparent', color: 'var(--color-text)', cursor: 'pointer' }}
          >
            Cancelar
          </button>
          <button
            className="hov-danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await confirm.run()
              onClose()
            }}
            style={{ fontSize: 14, padding: '7px 14px', borderRadius: 8, border: `1px solid ${RED}`, background: 'transparent', color: REDT, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1 }}
          >
            {busy ? 'Eliminando…' : confirm.action}
          </button>
        </div>
      </div>
    </div>
  )
}
