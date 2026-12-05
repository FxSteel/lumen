import { mkdir, rm, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { getMemberWorkspaceIds, getSessionUser } from '@/lib/server/auth'
import { MAX_UPLOAD_BYTES, canWriteObject, resolveObjectPath } from '@/lib/server/storage'

/**
 * POST   /api/storage/:bucket  multipart { path, file, upsert }  -> sube un archivo
 * PUT    /api/storage/:bucket?path=...  body = archivo crudo     -> sube con progreso (XHR)
 * DELETE /api/storage/:bucket  json { paths: string[] }          -> borra archivos
 * Lectura pública en /storage/v1/object/public/:bucket/:path (misma URL que Supabase).
 */

type Params = { params: Promise<{ bucket: string }> }

function storageError(message: string, code: string, status: number) {
  return NextResponse.json({ error: { message, code, details: null, hint: null } }, { status })
}

export async function POST(request: NextRequest, { params }: Params) {
  const user = await getSessionUser(request)
  if (!user) return storageError('Not authenticated', 'UNAUTHORIZED', 401)
  const { bucket } = await params

  const form = await request.formData().catch(() => null)
  const objectPath = form?.get('path')
  const file = form?.get('file')
  if (typeof objectPath !== 'string' || !(file instanceof Blob)) {
    return storageError('Missing path or file', 'InvalidRequest', 400)
  }
  if (file.size > MAX_UPLOAD_BYTES) return storageError('The object exceeded the maximum allowed size', 'EntityTooLarge', 413)

  const fullPath = resolveObjectPath(bucket, objectPath)
  if (!fullPath) return storageError('Invalid bucket or path', 'InvalidKey', 400)
  if (!(await canWriteObject(objectPath, await getMemberWorkspaceIds(user.id)))) {
    return storageError('new row violates row-level security policy', 'Unauthorized', 403)
  }

  const upsert = form?.get('upsert') === 'true'
  if (!upsert) {
    const exists = await access(fullPath).then(() => true, () => false)
    if (exists) return storageError('The resource already exists', 'Duplicate', 409)
  }

  await mkdir(path.dirname(fullPath), { recursive: true })
  await writeFile(fullPath, Buffer.from(await file.arrayBuffer()))
  return NextResponse.json({ path: objectPath })
}

export async function PUT(request: NextRequest, { params }: Params) {
  const user = await getSessionUser(request)
  if (!user) return storageError('Not authenticated', 'UNAUTHORIZED', 401)
  const { bucket } = await params

  const objectPath = request.nextUrl.searchParams.get('path') ?? ''
  const fullPath = resolveObjectPath(bucket, objectPath)
  if (!fullPath) return storageError('Invalid bucket or path', 'InvalidKey', 400)
  if (Number(request.headers.get('content-length') || 0) > MAX_UPLOAD_BYTES) {
    return storageError('The object exceeded the maximum allowed size', 'EntityTooLarge', 413)
  }
  if (!(await canWriteObject(objectPath, await getMemberWorkspaceIds(user.id)))) {
    return storageError('new row violates row-level security policy', 'Unauthorized', 403)
  }

  const data = Buffer.from(await request.arrayBuffer())
  if (data.length > MAX_UPLOAD_BYTES) return storageError('The object exceeded the maximum allowed size', 'EntityTooLarge', 413)
  await mkdir(path.dirname(fullPath), { recursive: true })
  await writeFile(fullPath, data)
  return NextResponse.json({ path: objectPath })
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const user = await getSessionUser(request)
  if (!user) return storageError('Not authenticated', 'UNAUTHORIZED', 401)
  const { bucket } = await params

  const body = (await request.json().catch(() => ({}))) as { paths?: unknown }
  const paths = Array.isArray(body.paths) ? body.paths.filter((p): p is string => typeof p === 'string') : []
  const workspaceIds = await getMemberWorkspaceIds(user.id)

  for (const objectPath of paths) {
    const fullPath = resolveObjectPath(bucket, objectPath)
    if (!fullPath) return storageError(`Invalid path: ${objectPath}`, 'InvalidKey', 400)
    if (!(await canWriteObject(objectPath, workspaceIds))) {
      return storageError('new row violates row-level security policy', 'Unauthorized', 403)
    }
    await rm(fullPath, { force: true })
  }
  return NextResponse.json({ error: null })
}
