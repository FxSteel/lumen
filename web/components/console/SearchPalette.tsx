'use client'

/**
 * Paleta ⌘K: busca canciones por título, autor o una frase de la letra.
 * Enter / clic → la agrega a la escena actual (si no está) y la abre.
 * Si no hay coincidencia exacta, ofrece «Crear canción».
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Music, Plus, Search } from 'lucide-react'
import type { Song } from '@/lib/store'
import type { SongSummary } from './useSongLibrary'
import { normalizeSearch } from './useSongLibrary'
import { ACCENT, MUTE, tint } from './tokens'

interface SearchPaletteProps {
  songs: Song[]
  summaries: Record<string, SongSummary>
  inActiveScene: (songId: string) => boolean
  hasActiveScene: boolean
  onPick: (song: Song) => void
  onCreate: (title: string) => void
  onClose: () => void
}

type Result =
  | { kind: 'song'; song: Song; sub: string }
  | { kind: 'create'; title: string }

const MAX_RESULTS = 30

export default function SearchPalette({ songs, summaries, inActiveScene, hasActiveScene, onPick, onCreate, onClose }: SearchPaletteProps) {
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const results = useMemo<Result[]>(() => {
    const nq = normalizeSearch(q)
    const out: Result[] = []
    const ordered = [...songs].sort((a, b) => a.title.localeCompare(b.title, 'es'))
    for (const song of ordered) {
      const sum = summaries[song.id]
      const inTitle = normalizeSearch(song.title).includes(nq) || normalizeSearch(song.author ?? '').includes(nq)
      const line = nq && !inTitle ? sum?.lines.find((l) => normalizeSearch(l).includes(nq)) : undefined
      if (!nq || inTitle || line) {
        const meta = [song.tonality ? `Tono ${song.tonality}` : song.author, sum ? `${sum.count} diapositivas` : null].filter(Boolean).join(' · ')
        out.push({ kind: 'song', song, sub: line ? `«${line}»` : meta || '—' })
      }
      if (out.length >= MAX_RESULTS) break
    }
    const exact = songs.some((s) => normalizeSearch(s.title) === nq)
    if (q.trim() && !exact) out.push({ kind: 'create', title: q.trim() })
    return out
  }, [q, songs, summaries])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${hi}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [hi])

  const choose = (r: Result | undefined) => {
    if (!r) return
    if (r.kind === 'create') onCreate(r.title)
    else onPick(r.song)
  }

  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 30, background: 'color-mix(in srgb, #0b0c14 55%, transparent)' }} />
      <div
        style={{
          position: 'fixed',
          zIndex: 31,
          top: 72,
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'min(600px, calc(100vw - 32px))',
          borderRadius: 14,
          background: 'var(--color-surface)',
          boxShadow: 'var(--shadow-lg)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 14px', height: 52, borderBottom: '1px solid var(--color-divider)' }}>
          <Search size={18} style={{ color: ACCENT }} />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setHi(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setHi((h) => Math.min(h + 1, results.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setHi((h) => Math.max(h - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                choose(results[hi])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              }
            }}
            placeholder="Título o frase de la letra…"
            style={{ flex: 1, border: 0, background: 'transparent', color: 'var(--color-text)', font: 'inherit', fontSize: 16, outline: 'none' }}
          />
          <span style={{ fontSize: 11, border: '1px solid var(--color-divider)', borderRadius: 4, padding: '0 5px', color: MUTE }}>Esc</span>
        </div>
        <div ref={listRef} style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 420, overflow: 'auto' }}>
          <div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', padding: '6px 8px', color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>
            {q ? `${results.filter((r) => r.kind === 'song').length} resultados` : 'Biblioteca'}
          </div>
          {results.map((r, i) => {
            const inScene = r.kind === 'song' && inActiveScene(r.song.id)
            const tag = r.kind === 'create' ? 'Nueva' : inScene ? 'En la escena' : hasActiveScene ? '+ Agregar' : 'Abrir'
            const tagMuted = inScene || (r.kind === 'song' && !hasActiveScene)
            return (
              <div
                key={r.kind === 'song' ? r.song.id : 'create'}
                data-idx={i}
                className="hov-accent"
                onMouseEnter={() => setHi(i)}
                onClick={() => choose(r)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '9px 10px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  background: i === hi ? tint('var(--color-accent)') : 'transparent',
                }}
              >
                {r.kind === 'create' ? <Plus size={17} style={{ color: ACCENT }} /> : <Music size={17} style={{ color: ACCENT }} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14 }}>{r.kind === 'create' ? `Crear canción «${r.title}»` : r.song.title}</div>
                  <div style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'color-mix(in srgb, var(--color-text) 62%, transparent)' }}>
                    {r.kind === 'create' ? 'Nueva en la biblioteca' : r.sub}
                  </div>
                </div>
                <span
                  style={{
                    fontSize: 11,
                    padding: '2px 8px',
                    borderRadius: 6,
                    whiteSpace: 'nowrap',
                    color: tagMuted ? MUTE : ACCENT,
                    border: `1px solid ${tagMuted ? 'var(--color-divider)' : 'var(--color-accent)'}`,
                  }}
                >
                  {tag}
                </span>
              </div>
            )
          })}
          {results.length === 0 && <div style={{ padding: '18px 10px', fontSize: 13, color: MUTE }}>Sin resultados para «{q}».</div>}
        </div>
      </div>
    </>
  )
}
