/**
 * Letra en texto ⇄ diapositivas (editor de canciones de la consola).
 *
 * Formato:   [Verso 1]          ← encabezado de parte
 *            Primera línea
 *            Segunda línea
 *                                ← línea en blanco = otra diapositiva de la misma parte
 *            Tercera línea
 *
 *            [Coro]
 *            …
 */

import type { SongSlide } from '@/lib/store'

export type EditableSlideType = Exclude<SongSlide['type'], 'bible_verse'>

export const EDITABLE_SLIDE_TYPES: EditableSlideType[] = [
  'verse', 'chorus', 'bridge', 'prechorus', 'tag', 'intro', 'outro', 'ending', 'other',
]

export interface LyricSlide {
  type: EditableSlideType
  /** null cuando el encabezado es el nombre estándar de la parte (p. ej. «Coro»). */
  label: string | null
  content: string
}

/** Nombre visible de cada tipo; también es el encabezado que escribe el editor. */
export const PART_NAMES: Record<EditableSlideType, string> = {
  verse: 'Verso',
  chorus: 'Coro',
  bridge: 'Puente',
  prechorus: 'Pre-coro',
  tag: 'Tag',
  intro: 'Intro',
  outro: 'Outro',
  ending: 'Final',
  other: 'Otro',
}

/** Chips «Insertar parte» del editor (orden del diseño). */
export const INSERTABLE_PARTS = ['Verso', 'Pre-coro', 'Coro', 'Puente', 'Intro', 'Final']

const norm = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s_-]+/g, '').replace(/\d+$/, '')

const TYPE_BY_NAME: Record<string, EditableSlideType> = {
  verso: 'verse', verse: 'verse', estrofa: 'verse',
  coro: 'chorus', chorus: 'chorus',
  puente: 'bridge', bridge: 'bridge',
  precoro: 'prechorus', prechorus: 'prechorus',
  tag: 'tag',
  intro: 'intro', introduccion: 'intro',
  outro: 'outro',
  final: 'ending', ending: 'ending', cierre: 'ending',
}

export function typeForHeader(header: string): EditableSlideType {
  return TYPE_BY_NAME[norm(header)] ?? 'other'
}

/** Encabezado a mostrar para una diapositiva existente. */
export function headerForSlide(slide: Pick<SongSlide, 'type' | 'label'>): string {
  if (slide.label && slide.label.trim()) return slide.label.trim()
  return slide.type === 'bible_verse' ? 'Versículo' : PART_NAMES[slide.type]
}

export function parseLyrics(text: string): LyricSlide[] {
  const out: LyricSlide[] = []
  let header: string | null = null
  ;(text || '')
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .forEach((block) => {
      let lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
      if (!lines.length) return
      const m = lines[0].match(/^\[(.+)\]$/)
      if (m) {
        header = m[1].trim()
        lines = lines.slice(1)
      }
      if (!lines.length && !m) return
      const name = header ?? 'Verso'
      const type = typeForHeader(name)
      out.push({ type, label: name === PART_NAMES[type] ? null : name, content: lines.join('\n') })
    })
  return out
}

/** Serializa las diapositivas de letra; el encabezado solo se repite cuando cambia la parte. */
export function serializeLyrics(slides: Pick<SongSlide, 'type' | 'label' | 'content'>[]): string {
  let prev: string | null = null
  return slides
    .filter((s) => s.type !== 'bible_verse')
    .map((s) => {
      const header = headerForSlide(s)
      const block = header === prev ? s.content : `[${header}]\n${s.content}`
      prev = header
      return block
    })
    .join('\n\n')
}

/** Partes distintas en orden de aparición, para la columna «Estructura». */
export function songStructure(slides: Pick<SongSlide, 'type'>[]): string[] {
  const seen = new Set<string>()
  const parts: string[] = []
  for (const s of slides) {
    if (s.type === 'bible_verse') continue
    const name = PART_NAMES[s.type]
    if (!seen.has(name)) {
      seen.add(name)
      parts.push(name)
    }
  }
  return parts
}
