'use client'

/**
 * Pestaña «Canciones»: biblioteca del workspace (crear, revisar, mantener).
 * Tabla del diseño: Canción · Tono · Estructura · Diap. · Escenas · Editada · acciones.
 */

import { useMemo, useState } from 'react'
import { Check, Filter, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Song } from '@/lib/store'
import type { SongSummary } from './useSongLibrary'
import { normalizeSearch } from './useSongLibrary'
import { ACCENT, AMBER, MUTE, REDT, overline } from './tokens'

type SortId = 'az' | 'rec' | 'uso'

interface LibraryViewProps {
  songs: Song[]
  summaries: Record<string, SongSummary>
  sceneUsage: Record<string, number>
  inActiveScene: (songId: string) => boolean
  activeSceneName: string | null
  onAddToScene: (song: Song) => void
  onEdit: (song: Song) => void
  onDelete: (song: Song) => void
  onNewSong: (title: string) => void
}

const COLS = 'minmax(220px, 2.2fr) 60px minmax(200px, 2fr) 70px 90px 110px 132px'
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fmtDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

export default function LibraryView({
  songs,
  summaries,
  sceneUsage,
  inActiveScene,
  activeSceneName,
  onAddToScene,
  onEdit,
  onDelete,
  onNewSong,
}: LibraryViewProps) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortId>('az')

  const rows = useMemo(() => {
    const q = normalizeSearch(query)
    const filtered = songs.filter((s) => {
      if (!q) return true
      return (
        normalizeSearch(s.title).includes(q) ||
        normalizeSearch(s.author ?? '').includes(q) ||
        (summaries[s.id]?.searchText ?? '').includes(q)
      )
    })
    return filtered.sort((a, b) => {
      if (sort === 'rec') return b.updated_at.localeCompare(a.updated_at)
      if (sort === 'uso') return (sceneUsage[b.id] ?? 0) - (sceneUsage[a.id] ?? 0) || a.title.localeCompare(b.title, 'es')
      return a.title.localeCompare(b.title, 'es')
    })
  }, [songs, summaries, sceneUsage, query, sort])

  const headerCell = { padding: '0 12px', ...overline }

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 14, padding: '20px 24px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: AMBER }}>Biblioteca</div>
          <div className="font-heading" style={{ fontSize: 24, fontWeight: 600 }}>Canciones</div>
          <div style={{ fontSize: 13, color: MUTE }}>
            {songs.length} canciones · aquí se crean, revisan y mantienen. Para operar la reunión, usa Escena.
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            height: 34,
            width: 'min(320px, 100%)',
            padding: '0 10px',
            border: '1px solid var(--color-divider)',
            borderRadius: 8,
            background: 'var(--color-surface)',
          }}
        >
          <Filter size={14} style={{ color: MUTE }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar por título, autor o letra…"
            style={{ flex: 1, minWidth: 0, border: 0, background: 'transparent', color: 'var(--color-text)', font: 'inherit', fontSize: 13, outline: 'none' }}
          />
        </div>
        <div style={{ display: 'flex', border: '1px solid var(--color-divider)', borderRadius: 8, overflow: 'hidden', fontSize: 12.5, height: 34 }}>
          {(
            [
              ['az', 'A–Z'],
              ['rec', 'Recientes'],
              ['uso', 'Más usadas'],
            ] as [SortId, string][]
          ).map(([id, n]) => (
            <div
              key={id}
              className="hov"
              onClick={() => setSort(id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '0 11px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                color: sort === id ? AMBER : 'var(--color-text)',
                background: sort === id ? 'color-mix(in srgb, var(--amber) 12%, transparent)' : 'transparent',
              }}
            >
              {n}
            </div>
          ))}
        </div>
        <div
          className="hov-accent"
          onClick={() => onNewSong(query.trim())}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            height: 34,
            fontSize: 13,
            padding: '0 12px',
            borderRadius: 8,
            border: '1px solid var(--color-accent)',
            color: ACCENT,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <Plus size={14} />
          Nueva canción
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid var(--color-divider)', borderRadius: 10 }}>
        <div style={{ minWidth: 880 }}>
          <div
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 1,
              display: 'grid',
              gridTemplateColumns: COLS,
              alignItems: 'center',
              height: 36,
              background: 'var(--color-surface)',
              borderBottom: '1px solid var(--color-divider)',
            }}
          >
            <div style={headerCell}>Canción</div>
            <div style={headerCell}>Tono</div>
            <div style={headerCell}>Estructura</div>
            <div style={headerCell}>Diap.</div>
            <div style={headerCell}>Escenas</div>
            <div style={headerCell}>Editada</div>
            <div />
          </div>

          {rows.map((s) => {
            const sum = summaries[s.id]
            const uses = sceneUsage[s.id] ?? 0
            const inScene = inActiveScene(s.id)
            return (
              <div
                key={s.id}
                className="hov-soft"
                onClick={() => onEdit(s)}
                style={{
                  display: 'grid',
                  gridTemplateColumns: COLS,
                  alignItems: 'center',
                  minHeight: 56,
                  borderBottom: '1px solid color-mix(in srgb, var(--color-text) 7%, transparent)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ padding: '8px 12px', minWidth: 0 }}>
                  <div style={{ fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.title}</div>
                  <div style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: MUTE }}>
                    {s.author || '—'}
                    {sum?.firstLine ? ` · «${sum.firstLine}»` : ''}
                  </div>
                </div>
                <div style={{ padding: '0 12px', fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{s.tonality || '—'}</div>
                <div style={{ padding: '0 12px', display: 'flex', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
                  {(sum?.parts ?? []).map((p) => (
                    <span
                      key={p}
                      style={{ fontSize: 11, padding: '1px 7px', borderRadius: 5, whiteSpace: 'nowrap', background: 'color-mix(in srgb, var(--color-text) 8%, transparent)' }}
                    >
                      {p}
                    </span>
                  ))}
                </div>
                <div style={{ padding: '0 12px', fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{sum ? sum.count : '…'}</div>
                <div style={{ padding: '0 12px', fontSize: 12.5, color: uses ? 'var(--color-text)' : MUTE }}>
                  {uses ? `${uses} ${uses === 1 ? 'escena' : 'escenas'}` : 'Sin usar'}
                </div>
                <div style={{ padding: '0 12px', fontSize: 12.5, color: MUTE }}>{fmtDate(s.updated_at)}</div>
                <div style={{ padding: '0 10px', display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
                  <div
                    className="hov-accent"
                    title={
                      !activeSceneName ? 'Crea una escena primero' : inScene ? 'Ya está en la escena actual' : 'Agregar a la escena actual'
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      onAddToScene(s)
                    }}
                    style={{ ...actionBtn, color: inScene ? MUTE : ACCENT }}
                  >
                    {inScene ? <Check size={16} /> : <Plus size={16} />}
                  </div>
                  <div
                    className="hov"
                    title="Editar"
                    onClick={(e) => {
                      e.stopPropagation()
                      onEdit(s)
                    }}
                    style={actionBtn}
                  >
                    <Pencil size={16} />
                  </div>
                  <div
                    className="hov-danger"
                    title="Eliminar"
                    onClick={(e) => {
                      e.stopPropagation()
                      onDelete(s)
                    }}
                    style={{ ...actionBtn, color: REDT }}
                  >
                    <Trash2 size={16} />
                  </div>
                </div>
              </div>
            )
          })}

          {rows.length === 0 && (
            <div style={{ padding: '24px 12px', fontSize: 13, color: MUTE }}>
              {query ? <>Sin coincidencias para «{query}». </> : <>Todavía no hay canciones. </>}
              <span onClick={() => onNewSong(query.trim())} style={{ color: ACCENT, cursor: 'pointer' }}>
                Crear canción
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const actionBtn = {
  width: 32,
  height: 32,
  display: 'grid',
  placeItems: 'center',
  borderRadius: 7,
  cursor: 'pointer',
}
