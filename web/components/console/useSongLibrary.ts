'use client'

/**
 * useSongLibrary — resumen de diapositivas por canción para la Biblioteca y la búsqueda ⌘K:
 * cantidad, primera línea, estructura (partes) y el texto completo para buscar por letra.
 */

import { useCallback, useEffect, useState } from 'react'
import { db } from '@/lib/db/client'
import type { Song, SongSlide } from '@/lib/store'
import { songStructure } from '@/lib/lyrics'

export interface SongSummary {
  count: number
  firstLine: string
  parts: string[]
  /** Letra completa en minúsculas y sin acentos, para filtrar. */
  searchText: string
  /** Líneas originales, para mostrar la coincidencia en la búsqueda. */
  lines: string[]
}

export const normalizeSearch = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

const EMPTY: Record<string, SongSummary> = {}

type SlideRow = Pick<SongSlide, 'song_id' | 'position' | 'type' | 'content'>

export function useSongLibrary(songs: Song[]) {
  const [summaries, setSummaries] = useState<Record<string, SongSummary>>({})
  const [version, setVersion] = useState(0)
  const songIds = songs.map((s) => s.id).join(',')

  useEffect(() => {
    const ids = songIds ? songIds.split(',') : []
    if (ids.length === 0) return
    let cancelled = false
    const load = async () => {
      const { data, error } = await db
        .from<SlideRow[]>('song_slides')
        .select('song_id, position, type, content')
        .in('song_id', ids)
        .order('position', { ascending: true })
      if (cancelled || error || !data) return
      const bySong: Record<string, SlideRow[]> = {}
      for (const row of data) (bySong[row.song_id] ??= []).push(row)
      const next: Record<string, SongSummary> = {}
      for (const id of ids) {
        const rows = bySong[id] ?? []
        const lyric = rows.filter((r) => r.type !== 'bible_verse')
        const lines = lyric.flatMap((r) => r.content.split('\n').map((l) => l.trim()).filter(Boolean))
        next[id] = {
          count: rows.length,
          firstLine: lines[0] ?? '',
          parts: songStructure(rows),
          searchText: normalizeSearch(lines.join(' ')),
          lines,
        }
      }
      setSummaries(next)
    }
    load()
    return () => {
      cancelled = true
    }
  }, [songIds, version])

  /** Recargar tras editar letras. */
  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  return { summaries: songIds ? summaries : EMPTY, refresh }
}
