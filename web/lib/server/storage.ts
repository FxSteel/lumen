import path from 'node:path'
import { sql } from '@/lib/server/db'

/**
 * Almacenamiento de archivos en disco (reemplaza Supabase Storage).
 * Estructura: <STORAGE_DIR>/<bucket>/<ruta>. En Dokploy, STORAGE_DIR debe ser un volumen persistente.
 */

export const STORAGE_DIR = path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), '.storage'))

export const MAX_UPLOAD_BYTES = Number(process.env.STORAGE_MAX_UPLOAD_MB || 500) * 1024 * 1024

// Buckets que usaba la app en Supabase (todos públicos de lectura).
export const BUCKETS = new Set(['workspace-assets', 'workspace-media', 'song-backgrounds'])

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Ruta absoluta segura dentro del bucket, o null si la ruta no es válida. */
export function resolveObjectPath(bucket: string, objectPath: string): string | null {
  if (!BUCKETS.has(bucket)) return null
  const segments = objectPath.split('/')
  if (segments.length < 2 || !segments.every((s) => SEGMENT.test(s) && s !== '..')) return null
  const bucketDir = path.join(STORAGE_DIR, bucket)
  const full = path.join(bucketDir, ...segments)
  return full.startsWith(bucketDir + path.sep) ? full : null
}

/**
 * La app nombra los archivos `<workspaceId>/...` o `<songId>/...`.
 * Se puede escribir solo si ese primer segmento es un workspace del usuario o una canción de uno.
 */
export async function canWriteObject(objectPath: string, workspaceIds: string[]): Promise<boolean> {
  const owner = objectPath.split('/')[0]
  if (workspaceIds.includes(owner)) return true
  if (workspaceIds.length === 0 || !/^[0-9a-f-]{36}$/i.test(owner)) return false
  const [song] = await sql`select 1 from songs where id = ${owner} and workspace_id in ${sql(workspaceIds)}`
  return Boolean(song)
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
}

export function contentTypeFor(filePath: string): string {
  return MIME_BY_EXT[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}
