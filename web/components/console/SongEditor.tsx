'use client'

/**
 * Editor de canción (modal del diseño): título, autor, tono y la letra en texto.
 * «[Coro]» abre una parte; una línea en blanco crea otra diapositiva de esa parte.
 * Guarda por /api/songs/save, que conserva la tipografía de las diapositivas existentes.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Music, Plus, Trash2, X } from 'lucide-react'
import { db } from '@/lib/db/client'
import type { Song, SongSlide } from '@/lib/store'
import { INSERTABLE_PARTS, PART_NAMES, parseLyrics, serializeLyrics } from '@/lib/lyrics'
import { ACCENT, MUTE, REDT, STAGE_BG } from './tokens'

export interface SongEditorTarget {
  song: Song | null // null = nueva
  initialTitle?: string
}

interface SongEditorProps {
  target: SongEditorTarget
  workspaceId: string
  onClose: () => void
  onSaved: (song: Song, slides: SongSlide[], isNew: boolean) => void
  onRequestDelete: (song: Song) => void
}

const fieldLabel = { display: 'flex', flexDirection: 'column' as const, gap: 5, fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 70%, transparent)' }
const fieldInput = {
  height: 36,
  padding: '0 10px',
  border: '1px solid var(--color-divider)',
  borderRadius: 8,
  background: 'var(--color-bg)',
  color: 'var(--color-text)',
  font: 'inherit',
  fontSize: 14,
  outline: 'none',
}

export default function SongEditor({ target, workspaceId, onClose, onSaved, onRequestDelete }: SongEditorProps) {
  const { song } = target
  const [title, setTitle] = useState(song?.title ?? target.initialTitle ?? '')
  const [author, setAuthor] = useState(song?.author ?? '')
  const [tonality, setTonality] = useState(song?.tonality ?? '')
  const [text, setText] = useState('')
  const [bibleCount, setBibleCount] = useState(0)
  const [loading, setLoading] = useState(!!song)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!song) return
    let cancelled = false
    db.from<SongSlide[]>('song_slides')
      .select('*')
      .eq('song_id', song.id)
      .order('position', { ascending: true })
      .then(({ data, error: err }) => {
        if (cancelled) return
        if (err) setError(err.message)
        else {
          setText(serializeLyrics(data ?? []))
          setBibleCount((data ?? []).filter((s) => s.type === 'bible_verse').length)
        }
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [song])

  const parsed = useMemo(() => parseLyrics(text), [text])

  const insertPart = (name: string) => {
    const ta = textRef.current
    const pos = ta ? ta.selectionStart : text.length
    let label = name
    if (name === 'Verso') {
      const verses = new Set(parsed.filter((p) => p.type === 'verse').map((p) => p.label ?? 'Verso'))
      label = `Verso ${verses.size + 1}`
    }
    const before = text.slice(0, pos).replace(/\s*$/, '')
    const after = text.slice(pos).replace(/^\s*/, '')
    const insert = `${before ? '\n\n' : ''}[${label}]\n`
    const next = before + insert + (after ? `\n\n${after}` : '')
    const caret = (before + insert).length
    setText(next)
    requestAnimationFrame(() => {
      ta?.focus()
      ta?.setSelectionRange(caret, caret)
    })
  }

  const save = async () => {
    if (!title.trim()) return setError('Falta el título')
    const slides = parsed.filter((p) => p.content)
    if (!slides.length) return setError('Agrega al menos una diapositiva')
    setSaving(true)
    setError(null)
    try {
      const response = await fetch('/api/songs/save', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: song?.id, workspaceId, title, author, tonality, slides }),
      })
      const body = await response.json()
      if (body.error) throw new Error(body.error.message)
      onSaved(body.data.song as Song, body.data.slides as SongSlide[], !song)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
      setSaving(false)
    }
  }

  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          save()
        }
      }}
      style={{ position: 'fixed', inset: 0, zIndex: 40, display: 'grid', placeItems: 'center', padding: 24, background: 'color-mix(in srgb, #0b0c14 62%, transparent)' }}
    >
      <div
        style={{
          width: 'min(900px, 100%)',
          height: 'min(640px, calc(100vh - 48px))',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 14,
          background: 'var(--color-surface)',
          boxShadow: 'var(--shadow-lg)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--color-divider)' }}>
          <Music size={18} style={{ color: ACCENT }} />
          <div className="font-heading" style={{ fontSize: 18, fontWeight: 600, flex: 1 }}>{song ? 'Editar canción' : 'Nueva canción'}</div>
          <div className="hov" onClick={onClose} style={{ width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 8, cursor: 'pointer' }}>
            <X size={16} />
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 290px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '16px 18px', minHeight: 0 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr) 90px', gap: 10 }}>
              <label style={fieldLabel}>
                Título
                <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nombre de la canción" style={fieldInput} />
              </label>
              <label style={fieldLabel}>
                Autor
                <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Opcional" style={fieldInput} />
              </label>
              <label style={fieldLabel}>
                Tono
                <input value={tonality} onChange={(e) => setTonality(e.target.value)} placeholder="D" style={fieldInput} />
              </label>
            </div>
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 70%, transparent)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ marginRight: 4 }}>Letra</span>
                <span style={{ marginLeft: 'auto', fontSize: 11.5, color: MUTE }}>Insertar parte:</span>
                {INSERTABLE_PARTS.map((n) => (
                  <div
                    key={n}
                    className="hov-border"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      insertPart(n)
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 12,
                      padding: '3px 9px',
                      borderRadius: 6,
                      border: '1px solid var(--color-divider)',
                      color: 'var(--color-text)',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Plus size={10} />
                    {n}
                  </div>
                ))}
              </div>
              <textarea
                ref={textRef}
                value={loading ? 'Cargando…' : text}
                disabled={loading}
                onChange={(e) => setText(e.target.value)}
                placeholder={'[Verso 1]\nPrimera línea\nSegunda línea\n\n[Coro]\n…'}
                style={{
                  flex: 1,
                  minHeight: 0,
                  resize: 'none',
                  padding: '10px 12px',
                  border: '1px solid var(--color-divider)',
                  borderRadius: 8,
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  font: '14px/1.55 ui-monospace, Menlo, monospace',
                  outline: 'none',
                  userSelect: 'text',
                }}
              />
            </div>
            <div style={{ fontSize: 11.5, lineHeight: 1.5, color: MUTE }}>
              Toca una parte para insertarla donde está el cursor (o escribe [Coro] a mano). Todo lo que sigue pertenece a esa
              parte; una línea en blanco crea otra diapositiva de la misma parte.
              {bibleCount > 0 && ` Esta canción tiene ${bibleCount} versículo(s) bíblico(s): se conservan al final.`}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: 16,
              borderLeft: '1px solid var(--color-divider)',
              background: 'color-mix(in srgb, var(--color-bg) 50%, transparent)',
              minHeight: 0,
            }}
          >
            <div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: MUTE }}>
              Vista previa · {parsed.length} {parsed.length === 1 ? 'diapositiva' : 'diapositivas'}
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {parsed.map((p, i) => (
                <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 70%, transparent)' }}>
                    {i + 1} · {p.label ?? PART_NAMES[p.type]}
                  </div>
                  {p.content ? (
                    <div
                      title={p.content.split('\n').length > 3 ? 'Más de 3 líneas: puede verse pequeña en pantalla' : undefined}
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
                        boxShadow: p.content.split('\n').length > 3 ? '0 0 0 1.5px oklch(0.8 0.13 85)' : 'none',
                      }}
                    >
                      {p.content}
                    </div>
                  ) : (
                    <div
                      style={{
                        aspectRatio: '16 / 9',
                        borderRadius: 6,
                        background: STAGE_BG,
                        border: '1px dashed color-mix(in srgb, var(--color-text) 28%, transparent)',
                        display: 'grid',
                        placeItems: 'center',
                        font: '11px ui-monospace, Menlo, monospace',
                        color: '#6d6e80',
                      }}
                    >
                      diapositiva vacía
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--color-divider)' }}>
          {song && (
            <div
              className="hov-danger"
              onClick={() => onRequestDelete(song)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, padding: '6px 10px', borderRadius: 8, cursor: 'pointer', color: REDT }}
            >
              <Trash2 size={14} />
              Eliminar canción
            </div>
          )}
          {error && <div style={{ fontSize: 13, color: REDT }}>{error}</div>}
          <div style={{ flex: 1 }} />
          <div className="hov" onClick={onClose} style={{ fontSize: 14, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--color-divider)', cursor: 'pointer' }}>
            Cancelar
          </div>
          <div
            className="hov-accent"
            onClick={() => !saving && !loading && save()}
            title="Guardar (⌘↵)"
            style={{
              fontSize: 14,
              padding: '7px 14px',
              borderRadius: 8,
              border: '1px solid var(--color-accent)',
              color: ACCENT,
              cursor: saving || loading ? 'default' : 'pointer',
              opacity: saving || loading ? 0.6 : 1,
            }}
          >
            {saving ? 'Guardando…' : 'Guardar'}
          </div>
        </div>
      </div>
    </div>
  )
}

