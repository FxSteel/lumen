'use client'

/**
 * Columna izquierda de la vista Escena: selector de escena + setlist.
 * - Menú de escenas: cambiar, crear (con nombre), renombrar y eliminar la actual.
 * - Setlist: clic abre la canción; arrastrar reordena; × la quita de la escena.
 */

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, GripVertical, Music, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Song } from '@/lib/store'
import type { ScenesApi } from './useScenes'
import { ACCENT, AMBER, MUTE, RED, REDT, hoverText } from './tokens'

interface SceneAsideProps {
  scenes: ScenesApi
  songsById: Map<string, Song>
  selectedSongId: string | null
  liveSongId: string | null
  onOpenSong: (songId: string) => void
  onOpenSearch: () => void
  onRequestDeleteScene: (sceneId: string) => void
  notify: (message: string) => void
}

const inputStyle = {
  flex: 1,
  minWidth: 0,
  height: 30,
  padding: '0 8px',
  border: '1px solid var(--color-divider)',
  borderRadius: 7,
  background: 'var(--color-bg)',
  color: 'var(--color-text)',
  font: 'inherit',
  fontSize: 13,
  outline: 'none',
}

export default function SceneAside({
  scenes,
  songsById,
  selectedSongId,
  liveSongId,
  onOpenSong,
  onOpenSearch,
  onRequestDeleteScene,
  notify,
}: SceneAsideProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [draftName, setDraftName] = useState<string | null>(null) // nueva escena
  const [renaming, setRenaming] = useState<string | null>(null) // renombrar actual
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const active = scenes.activeScene

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
        setDraftName(null)
        setRenaming(null)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [menuOpen])

  const submitNewScene = async () => {
    const name = draftName?.trim()
    if (!name) return
    const created = await scenes.createScene(name)
    if (created) {
      setDraftName(null)
      setMenuOpen(false)
      notify(`Escena «${created.name}» creada`)
      onOpenSearch()
    }
  }

  const submitRename = async () => {
    if (!active || !renaming?.trim()) return
    if (await scenes.renameScene(active.id, renaming)) {
      setRenaming(null)
      notify('Escena renombrada')
    }
  }

  const finishDrop = async () => {
    if (dragId && dropIndex !== null) {
      const from = scenes.items.findIndex((it) => it.id === dragId)
      const to = dropIndex > from ? dropIndex - 1 : dropIndex
      await scenes.moveItem(dragId, to)
    }
    setDragId(null)
    setDropIndex(null)
  }

  return (
    <aside
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        padding: '14px 10px',
        borderRight: '1px solid var(--color-divider)',
        minHeight: 0,
      }}
    >
      {/* Encabezado de escena */}
      <div ref={menuRef}>
        <div style={{ padding: '0 0 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
          <div
            className="hov"
            onClick={() => setMenuOpen((v) => !v)}
            style={{ flex: 1, minWidth: 0, padding: '4px 6px', borderRadius: 8, cursor: 'pointer' }}
          >
            <div style={{ fontSize: 10, letterSpacing: '.08em', textTransform: 'uppercase', color: AMBER }}>Escena</div>
            <div style={{ fontSize: 14, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {active?.name ?? (scenes.loading ? 'Cargando…' : 'Sin escenas')}
              </span>
              <ChevronDown size={11} style={{ opacity: 0.7, flex: 'none' }} />
            </div>
            <div style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>
              {scenes.items.length} {scenes.items.length === 1 ? 'elemento' : 'elementos'}
            </div>
          </div>
          <div
            className="hov-accent"
            onClick={() => (active ? onOpenSearch() : (setMenuOpen(true), setDraftName('')))}
            title="Agregar a la escena (⌘K)"
            style={{ width: 28, height: 28, display: 'grid', placeItems: 'center', borderRadius: 6, color: ACCENT, cursor: 'pointer' }}
          >
            <Plus size={16} />
          </div>
        </div>

        {menuOpen && (
          <div
            style={{
              position: 'absolute',
              top: 66,
              left: 10,
              right: 10,
              zIndex: 5,
              padding: 6,
              borderRadius: 10,
              background: 'var(--color-surface)',
              boxShadow: 'var(--shadow-lg)',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {scenes.scenes.map((sc) => {
              const cur = sc.id === active?.id
              if (cur && renaming !== null) {
                return (
                  <form
                    key={sc.id}
                    onSubmit={(e) => {
                      e.preventDefault()
                      submitRename()
                    }}
                    style={{ display: 'flex', gap: 4, padding: 4 }}
                  >
                    <input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} style={inputStyle} />
                    <button type="submit" className="hov-accent" style={iconBtn(ACCENT)} title="Guardar">
                      <Check size={14} />
                    </button>
                  </form>
                )
              }
              return (
                <div
                  key={sc.id}
                  className="hov-accent row-host"
                  onClick={() => {
                    if (!cur) {
                      scenes.selectScene(sc.id)
                      notify(`Escena: ${sc.name}`)
                    }
                    setMenuOpen(false)
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: 8,
                    borderRadius: 7,
                    cursor: 'pointer',
                    background: cur ? 'color-mix(in srgb, var(--color-text) 6%, transparent)' : 'transparent',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sc.name}</div>
                    <div style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>
                      {scenes.itemCount(sc.id)} elementos
                    </div>
                  </div>
                  {cur && (
                    <>
                      <span
                        className="row-actions hov"
                        title="Renombrar"
                        onClick={(e) => {
                          e.stopPropagation()
                          setRenaming(sc.name)
                        }}
                        style={iconBtn('var(--color-text)')}
                      >
                        <Pencil size={13} />
                      </span>
                      <span
                        className="row-actions hov-danger"
                        title="Eliminar escena"
                        onClick={(e) => {
                          e.stopPropagation()
                          setMenuOpen(false)
                          onRequestDeleteScene(sc.id)
                        }}
                        style={iconBtn(REDT)}
                      >
                        <Trash2 size={13} />
                      </span>
                      <Check size={14} style={{ color: AMBER, flex: 'none' }} />
                    </>
                  )}
                </div>
              )
            })}
            {draftName !== null ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  submitNewScene()
                }}
                style={{ display: 'flex', gap: 4, padding: 4 }}
              >
                <input
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Nombre (ej.: Domingo 10:00)"
                  style={inputStyle}
                />
                <button type="submit" className="hov-accent" style={iconBtn(ACCENT)} title="Crear">
                  <Check size={14} />
                </button>
              </form>
            ) : (
              <div
                className="hov-accent"
                onClick={() => setDraftName('')}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: 8, borderRadius: 7, fontSize: 13, color: ACCENT, cursor: 'pointer' }}
              >
                <Plus size={14} />
                Nueva escena
              </div>
            )}
          </div>
        )}
      </div>

      {/* Setlist */}
      <div
        style={{ display: 'flex', flexDirection: 'column', gap: 2, overflow: 'auto', minHeight: 0 }}
        onDragOver={(e) => dragId && e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          finishDrop()
        }}
      >
        {!scenes.loading && !active && (
          <div style={{ padding: '14px 8px', fontSize: 13, lineHeight: 1.5, color: MUTE }}>
            Aún no hay escenas.{' '}
            <span
              onClick={() => {
                setMenuOpen(true)
                setDraftName('')
              }}
              style={{ color: ACCENT, cursor: 'pointer' }}
            >
              Crear la primera
            </span>
          </div>
        )}
        {active && scenes.items.length === 0 && (
          <div style={{ padding: '14px 8px', fontSize: 13, lineHeight: 1.5, color: MUTE }}>
            Escena vacía. Agrega canciones con{' '}
            <span onClick={onOpenSearch} style={{ color: ACCENT, cursor: 'pointer' }}>
              + o ⌘K
            </span>
            , o desde la pestaña Canciones.
          </div>
        )}
        {scenes.items.map((it, i) => {
          const song = songsById.get(it.song_id)
          const isSel = selectedSongId === it.song_id
          const live = liveSongId === it.song_id
          const meta = song?.tonality ? `Tono ${song.tonality}` : song?.author || '—'
          return (
            <div
              key={it.id}
              draggable
              onDragStart={(e) => {
                setDragId(it.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                if (!dragId) return
                e.preventDefault()
                const rect = e.currentTarget.getBoundingClientRect()
                setDropIndex(e.clientY < rect.top + rect.height / 2 ? i : i + 1)
              }}
              onDragEnd={() => {
                setDragId(null)
                setDropIndex(null)
              }}
              className="row-host hov"
              onClick={() => onOpenSong(it.song_id)}
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '9px 8px',
                borderRadius: 8,
                cursor: 'pointer',
                opacity: dragId === it.id ? 0.4 : 1,
                background: isSel ? hoverText : 'transparent',
                boxShadow: [
                  isSel ? 'inset 0 0 0 1px var(--color-divider)' : '',
                  dropIndex === i ? `inset 0 2px 0 ${ACCENT}` : '',
                  dropIndex === i + 1 && i === scenes.items.length - 1 ? `inset 0 -2px 0 ${ACCENT}` : '',
                ]
                  .filter(Boolean)
                  .join(', ') || 'none',
              }}
            >
              <span
                style={{
                  width: 22,
                  height: 22,
                  flex: 'none',
                  display: 'grid',
                  placeItems: 'center',
                  borderRadius: 6,
                  fontSize: 11,
                  fontVariantNumeric: 'tabular-nums',
                  border: `1px solid ${live ? RED : 'var(--color-divider)'}`,
                  color: live ? REDT : 'var(--color-text)',
                }}
              >
                {i + 1}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {song?.title ?? 'Canción eliminada'}
                </div>
                <div style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 5, color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>
                  <Music size={11} />
                  {meta}
                </div>
              </div>
              {live && <span style={{ width: 7, height: 7, borderRadius: '50%', background: RED, flex: 'none' }} />}
              <span className="row-actions" style={{ display: 'flex', alignItems: 'center', flex: 'none' }}>
                <GripVertical size={13} style={{ color: MUTE, cursor: 'grab' }} />
                <span
                  className="hov-danger"
                  title="Quitar de la escena"
                  onClick={async (e) => {
                    e.stopPropagation()
                    if (await scenes.removeItem(it.id)) notify(`«${song?.title ?? 'Canción'}» quitada de la escena`)
                  }}
                  style={iconBtn(REDT)}
                >
                  <X size={13} />
                </span>
              </span>
            </div>
          )
        })}
      </div>
    </aside>
  )
}

function iconBtn(color: string) {
  return {
    width: 24,
    height: 24,
    flex: 'none' as const,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 6,
    cursor: 'pointer',
    color,
    border: 0,
    background: 'transparent',
    padding: 0,
  }
}
