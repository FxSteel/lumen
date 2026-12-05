import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { NextRequest } from 'next/server'
import { contentTypeFor, resolveObjectPath } from '@/lib/server/storage'

/**
 * GET /storage/v1/object/public/:bucket/:path
 * Sirve archivos públicos (logos, anuncios, fondos, multimedia). Mantiene la URL de Supabase
 * Storage porque la app la parsea para saber bucket/ruta al borrar o reemplazar.
 * Soporta Range para que los videos se puedan adelantar.
 */

type Params = { params: Promise<{ bucket: string; path: string[] }> }

export async function GET(request: NextRequest, { params }: Params) {
  const { bucket, path: segments } = await params
  const fullPath = resolveObjectPath(bucket, segments.join('/'))
  if (!fullPath) return new Response('Not found', { status: 404 })

  const info = await stat(fullPath).catch(() => null)
  if (!info?.isFile()) return new Response('Not found', { status: 404 })

  const headers = new Headers({
    'Content-Type': contentTypeFor(fullPath),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
    // Archivos subidos por usuarios: nunca ejecutar scripts (p. ej. un SVG) en el origen de la app.
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
  })

  const range = request.headers.get('range')
  const match = range?.match(/^bytes=(\d*)-(\d*)$/)
  if (match && (match[1] || match[2])) {
    const size = info.size
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
    headers.set('Content-Length', String(end - start + 1))
    const stream = Readable.toWeb(createReadStream(fullPath, { start, end })) as ReadableStream
    return new Response(stream, { status: 206, headers })
  }

  headers.set('Content-Length', String(info.size))
  return new Response(Readable.toWeb(createReadStream(fullPath)) as ReadableStream, { status: 200, headers })
}
