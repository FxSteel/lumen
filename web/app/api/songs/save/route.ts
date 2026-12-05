import { NextRequest, NextResponse } from 'next/server'
import { getMemberWorkspaceIds, getSessionUser } from '@/lib/server/auth'
import { sql } from '@/lib/server/db'
import { EDITABLE_SLIDE_TYPES, type LyricSlide } from '@/lib/lyrics'

/**
 * POST /api/songs/save
 * Crea o actualiza una canción y sus diapositivas en UNA transacción (editor de letra de la consola).
 *
 * body: { id?, workspaceId, title, author?, tonality?, slides: { type, label, content }[] }
 *
 * Las diapositivas existentes se reutilizan por orden: conservan id y tipografía
 * (font_size, line_height, letter_spacing); solo cambian tipo/etiqueta/texto/posición.
 * Las sobrantes se borran y las nuevas se insertan. Las de Biblia (bible_verse) no se
 * editan como letra: se conservan y quedan al final.
 */

const MAX_SLIDES = 500

function badRequest(message: string, status = 400) {
  return NextResponse.json({ data: null, error: { message, code: 'INVALID', details: null, hint: null } }, { status })
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser(request)
  if (!user) return badRequest('Not authenticated', 401)

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return badRequest('Invalid JSON body')

  const title = cleanText(body.title, 200)
  if (!title) return badRequest('Falta el título')
  const author = cleanText(body.author, 200)
  const tonality = cleanText(body.tonality, 20)

  const rawSlides = Array.isArray(body.slides) ? body.slides : []
  if (rawSlides.length === 0) return badRequest('Agrega al menos una diapositiva')
  if (rawSlides.length > MAX_SLIDES) return badRequest(`Máximo ${MAX_SLIDES} diapositivas`)
  const slides: LyricSlide[] = []
  for (const raw of rawSlides) {
    const s = raw as Record<string, unknown>
    if (typeof s.content !== 'string' || !EDITABLE_SLIDE_TYPES.includes(s.type as LyricSlide['type'])) {
      return badRequest('Diapositiva inválida')
    }
    slides.push({
      type: s.type as LyricSlide['type'],
      label: cleanText(s.label, 80),
      content: s.content.replace(/\r/g, '').trim(),
    })
  }

  const workspaceIds = await getMemberWorkspaceIds(user.id)
  if (workspaceIds.length === 0) return badRequest('Canción no encontrada', 404)
  const songId = typeof body.id === 'string' ? body.id : null
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null

  try {
    const result = await sql.begin(async (tx) => {
      let id: string
      if (songId) {
        const [song] = await tx`
          update songs set title = ${title}, author = ${author}, tonality = ${tonality}
          where id = ${songId} and workspace_id in ${tx(workspaceIds)}
          returning id
        `
        if (!song) return null
        id = song.id as string
      } else {
        if (!workspaceId || !workspaceIds.includes(workspaceId)) return null
        const [song] = await tx`
          insert into songs (workspace_id, created_by, title, author, tonality)
          values (${workspaceId}, ${user.id}, ${title}, ${author}, ${tonality})
          returning id
        `
        id = song.id as string
      }

      const existing = await tx`
        select id, type from song_slides where song_id = ${id} order by position asc
      `
      const lyricRows = existing.filter((r) => r.type !== 'bible_verse')
      const bibleRows = existing.filter((r) => r.type === 'bible_verse')

      // position es UNIQUE (song_id, position): primero se mueven todas a negativos.
      await tx`update song_slides set position = -position - 1 where song_id = ${id}`

      for (let i = 0; i < slides.length; i++) {
        const s = slides[i]
        const reuse = lyricRows[i]
        if (reuse) {
          await tx`
            update song_slides set type = ${s.type}, label = ${s.label}, content = ${s.content}, position = ${i}
            where id = ${reuse.id}
          `
        } else {
          await tx`
            insert into song_slides (song_id, position, type, label, content)
            values (${id}, ${i}, ${s.type}, ${s.label}, ${s.content})
          `
        }
      }
      const extra = lyricRows.slice(slides.length).map((r) => r.id as string)
      if (extra.length) await tx`delete from song_slides where id in ${tx(extra)}`
      for (let j = 0; j < bibleRows.length; j++) {
        await tx`update song_slides set position = ${slides.length + j} where id = ${bibleRows[j].id}`
      }

      // updated_at de la canción refleja también cambios de letra ("Editada" en la biblioteca).
      const [song] = await tx`update songs set updated_at = now() where id = ${id} returning *`
      const savedSlides = await tx`select * from song_slides where song_id = ${id} order by position asc`
      return { song, slides: savedSlides }
    })

    if (!result) return badRequest('Canción no encontrada', 404)
    return NextResponse.json({ data: result, error: null })
  } catch (err) {
    console.error('[API/SONGS/SAVE] Error:', err)
    return badRequest(err instanceof Error ? err.message : 'Error al guardar', 500)
  }
}
