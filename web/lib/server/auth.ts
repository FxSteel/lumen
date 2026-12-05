import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { NextRequest, NextResponse } from 'next/server'
import type postgres from 'postgres'
import { sql } from '@/lib/server/db'

/**
 * Auth propio sobre Postgres (reemplaza Supabase Auth).
 * - Contraseñas: scrypt con salt aleatorio (formato `scrypt$<salt>$<hash>`, base64url).
 * - Sesión: token aleatorio en cookie httpOnly; en BD solo se guarda su sha256.
 */

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>

export const SESSION_COOKIE = 'lumen_session'
const SESSION_TTL_DAYS = 30
const KEY_LENGTH = 64

export interface AuthUser {
  id: string
  email: string
  user_metadata: Record<string, unknown>
  created_at: string
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, KEY_LENGTH)
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, hashB64] = stored.split('$')
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false
  const expected = Buffer.from(hashB64, 'base64url')
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64url'), expected.length)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function toAuthUser(row: { id: string; email: string; user_metadata: unknown; created_at: Date | string }): AuthUser {
  return {
    id: row.id,
    email: row.email,
    user_metadata: (row.user_metadata as Record<string, unknown>) ?? {},
    created_at: new Date(row.created_at).toISOString(),
  }
}

export async function findUserByEmail(email: string) {
  const [row] = await sql`
    select id, email, password_hash, user_metadata, created_at
    from app_users where lower(email) = lower(${email})
  `
  return row as { id: string; email: string; password_hash: string; user_metadata: unknown; created_at: Date } | undefined
}

export async function createUser(email: string, password: string, metadata: Record<string, unknown>): Promise<AuthUser> {
  const passwordHash = await hashPassword(password)
  const [row] = await sql`
    insert into app_users (email, password_hash, user_metadata)
    values (${email.trim()}, ${passwordHash}, ${sql.json(metadata as postgres.JSONValue)})
    returning id, email, user_metadata, created_at
  `
  return toAuthUser(row as Parameters<typeof toAuthUser>[0])
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000)
  await sql`
    insert into app_sessions (token_hash, user_id, expires_at)
    values (${hashToken(token)}, ${userId}, ${expiresAt})
  `
  return { token, expiresAt }
}

export async function deleteSession(token: string): Promise<void> {
  await sql`delete from app_sessions where token_hash = ${hashToken(token)}`
}

export async function deleteOtherSessions(userId: string, keepToken: string): Promise<void> {
  await sql`delete from app_sessions where user_id = ${userId} and token_hash <> ${hashToken(keepToken)}`
}

/** Usuario dueño de la cookie de sesión, o null si no hay sesión válida. */
export async function getSessionUser(request: NextRequest): Promise<AuthUser | null> {
  const token = request.cookies.get(SESSION_COOKIE)?.value
  if (!token) return null
  const [row] = await sql`
    select u.id, u.email, u.user_metadata, u.created_at
    from app_sessions s join app_users u on u.id = s.user_id
    where s.token_hash = ${hashToken(token)} and s.expires_at > now()
  `
  return row ? toAuthUser(row as Parameters<typeof toAuthUser>[0]) : null
}

export function setSessionCookie(response: NextResponse, token: string, expiresAt: Date): void {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  })
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
}

/** Ids de los workspaces donde el usuario es miembro (equivalente a la RLS de Supabase). */
export async function getMemberWorkspaceIds(userId: string): Promise<string[]> {
  const rows = await sql`select workspace_id from workspace_members where user_id = ${userId}`
  return rows.map((r) => r.workspace_id as string)
}
