import { NextRequest, NextResponse } from 'next/server'
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  createUser,
  deleteOtherSessions,
  deleteSession,
  findUserByEmail,
  getSessionUser,
  hashPassword,
  setSessionCookie,
  verifyPassword,
} from '@/lib/server/auth'
import { sql } from '@/lib/server/db'

/**
 * Auth propio (reemplaza Supabase Auth):
 *   GET  /api/auth/session  -> { user | null }
 *   POST /api/auth/login    -> { email, password }            -> cookie de sesión
 *   POST /api/auth/signup   -> { email, password, metadata }
 *   POST /api/auth/logout
 *   POST /api/auth/user     -> { email?, password? }          (usuario de la sesión)
 * Errores con forma { error: { message, code } } como el resto de /api/db.
 */

const MIN_PASSWORD_LENGTH = 6

function authError(message: string, code: string, status: number) {
  return NextResponse.json({ user: null, error: { message, code, details: null, hint: null } }, { status })
}

type Params = { params: Promise<{ action: string }> }

export async function GET(request: NextRequest, { params }: Params) {
  const { action } = await params
  if (action !== 'session') return authError('Not found', 'NOT_FOUND', 404)
  const user = await getSessionUser(request)
  return NextResponse.json({ user, error: null }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest, { params }: Params) {
  const { action } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''

  switch (action) {
    case 'login': {
      const row = email ? await findUserByEmail(email) : undefined
      // Mismo mensaje para usuario inexistente o contraseña mala (no revelar cuentas).
      if (!row || !(await verifyPassword(password, row.password_hash))) {
        return authError('Invalid login credentials', 'invalid_credentials', 400)
      }
      const { token, expiresAt } = await createSession(row.id)
      const user = {
        id: row.id,
        email: row.email,
        user_metadata: (row.user_metadata as Record<string, unknown>) ?? {},
        created_at: new Date(row.created_at).toISOString(),
      }
      const response = NextResponse.json({ user, error: null })
      setSessionCookie(response, token, expiresAt)
      return response
    }

    case 'signup': {
      if (!email.includes('@')) return authError('Email inválido', 'validation_failed', 400)
      if (password.length < MIN_PASSWORD_LENGTH) {
        return authError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`, 'weak_password', 400)
      }
      if (await findUserByEmail(email)) return authError('User already registered', 'user_already_exists', 400)
      const metadata = body.metadata && typeof body.metadata === 'object' ? (body.metadata as Record<string, unknown>) : {}
      const user = await createUser(email, password, metadata)
      return NextResponse.json({ user, error: null })
    }

    case 'logout': {
      const token = request.cookies.get(SESSION_COOKIE)?.value
      if (token) await deleteSession(token)
      const response = NextResponse.json({ error: null })
      clearSessionCookie(response)
      return response
    }

    case 'user': {
      const user = await getSessionUser(request)
      if (!user) return authError('Not authenticated', 'UNAUTHORIZED', 401)

      if (email && email.toLowerCase() !== user.email.toLowerCase()) {
        if (!email.includes('@')) return authError('Email inválido', 'validation_failed', 400)
        if (await findUserByEmail(email)) return authError('Email already in use', 'email_exists', 400)
        await sql`update app_users set email = ${email} where id = ${user.id}`
        await sql`update profiles set email = ${email} where id = ${user.id}`
      }
      if (password) {
        if (password.length < MIN_PASSWORD_LENGTH) {
          return authError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`, 'weak_password', 400)
        }
        await sql`update app_users set password_hash = ${await hashPassword(password)} where id = ${user.id}`
        // Cambiar la contraseña cierra las demás sesiones abiertas.
        await deleteOtherSessions(user.id, request.cookies.get(SESSION_COOKIE)!.value)
      }
      return NextResponse.json({ user: await getSessionUser(request), error: null })
    }

    default:
      return authError('Not found', 'NOT_FOUND', 404)
  }
}
