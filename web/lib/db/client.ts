/**
 * Cliente de datos del navegador para Lumen (reemplaza @supabase/supabase-js).
 *
 * Mantiene la misma interfaz encadenable que usaba la app
 * (`db.from('songs').select('*').eq(...).order(...)`, `db.auth.*`, `db.storage.*`)
 * pero todo va a rutas propias de Next (/api/db, /api/auth/*, /api/storage/*),
 * que hablan con PostgreSQL. La sesión vive en una cookie httpOnly.
 */

import type { DbError, DbFilter, DbQuery, DbResult } from '@/lib/db/types'

export type { DbError } from '@/lib/db/types'

/* eslint-disable @typescript-eslint/no-explicit-any */

const networkError = (err: unknown): DbError => ({
  message: err instanceof Error ? err.message : 'Network error',
  code: 'FETCH_ERROR',
  details: null,
  hint: null,
})

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return (await response.json()) as T
}

type SingleMode = 'single' | 'maybeSingle' | null

class QueryBuilder<T = any[]> implements PromiseLike<DbResult<T>> {
  private query: DbQuery
  private singleMode: SingleMode = null

  constructor(table: string) {
    this.query = { table, action: 'select', filters: [] }
  }

  select(columns = '*'): this {
    if (this.query.action === 'select') this.query.columns = columns
    else {
      this.query.returning = true
      this.query.columns = columns
    }
    return this
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): this {
    this.query.action = 'insert'
    this.query.values = values
    return this
  }

  update(values: Record<string, unknown>): this {
    this.query.action = 'update'
    this.query.values = values
    return this
  }

  upsert(values: Record<string, unknown> | Record<string, unknown>[], options?: { onConflict?: string }): this {
    this.query.action = 'upsert'
    this.query.values = values
    this.query.onConflict = options?.onConflict
    return this
  }

  delete(): this {
    this.query.action = 'delete'
    return this
  }

  private filter(op: DbFilter['op'], column: string, value: unknown): this {
    this.query.filters!.push({ op, column, value })
    return this
  }

  eq(column: string, value: unknown) { return this.filter('eq', column, value) }
  neq(column: string, value: unknown) { return this.filter('neq', column, value) }
  gt(column: string, value: unknown) { return this.filter('gt', column, value) }
  gte(column: string, value: unknown) { return this.filter('gte', column, value) }
  lt(column: string, value: unknown) { return this.filter('lt', column, value) }
  lte(column: string, value: unknown) { return this.filter('lte', column, value) }
  in(column: string, values: readonly unknown[]) { return this.filter('in', column, values) }
  is(column: string, value: null | boolean) { return this.filter('is', column, value) }

  order(column: string, options?: { ascending?: boolean }): this {
    this.query.order = [...(this.query.order ?? []), { column, ascending: options?.ascending ?? true }]
    return this
  }

  limit(count: number): this {
    this.query.limit = count
    return this
  }

  single(): QueryBuilder<any> {
    this.singleMode = 'single'
    return this
  }

  maybeSingle(): QueryBuilder<any> {
    this.singleMode = 'maybeSingle'
    return this
  }

  private async execute(): Promise<DbResult<any>> {
    let result: DbResult
    try {
      result = await postJson<DbResult>('/api/db', this.query)
    } catch (err) {
      return { data: null, error: networkError(err) }
    }
    if (result.error || !this.singleMode) return result

    const rows = result.data ?? []
    // Mismos códigos que PostgREST para .single()/.maybeSingle().
    if (rows.length > 1 || (this.singleMode === 'single' && rows.length === 0)) {
      return {
        data: null,
        error: {
          message: 'JSON object requested, multiple (or no) rows returned',
          code: 'PGRST116',
          details: `The result contains ${rows.length} rows`,
          hint: null,
        },
      }
    }
    return { data: rows[0] ?? null, error: null }
  }

  then<R1 = DbResult<T>, R2 = never>(
    onfulfilled?: ((value: DbResult<T>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null
  ): PromiseLike<R1 | R2> {
    return this.execute().then(onfulfilled, onrejected)
  }
}

/* ------------------------------------------------------------------ auth */

export interface User {
  id: string
  email: string
  user_metadata: Record<string, any>
  created_at: string
}

export interface Session {
  user: User
}

export type AuthChangeEvent = 'SIGNED_IN' | 'SIGNED_OUT' | 'USER_UPDATED'

type AuthListener = (event: AuthChangeEvent, session: Session | null) => void

const authListeners = new Set<AuthListener>()
function emitAuth(event: AuthChangeEvent, session: Session | null) {
  authListeners.forEach((listener) => listener(event, session))
}

interface AuthResponse {
  user?: User | null
  error?: DbError | null
}

const auth = {
  async getSession(): Promise<{ data: { session: Session | null }; error: DbError | null }> {
    try {
      const response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' })
      const body = (await response.json()) as AuthResponse
      return { data: { session: body.user ? { user: body.user } : null }, error: body.error ?? null }
    } catch (err) {
      return { data: { session: null }, error: networkError(err) }
    }
  },

  async getUser(): Promise<{ data: { user: User | null }; error: DbError | null }> {
    const { data, error } = await auth.getSession()
    return { data: { user: data.session?.user ?? null }, error }
  },

  onAuthStateChange(callback: AuthListener) {
    authListeners.add(callback)
    return { data: { subscription: { unsubscribe: () => authListeners.delete(callback) } } }
  },

  async signInWithPassword(credentials: { email: string; password: string }) {
    try {
      const body = await postJson<AuthResponse>('/api/auth/login', credentials)
      if (body.error || !body.user) {
        return { data: { user: null, session: null }, error: body.error ?? networkError(null) }
      }
      const session = { user: body.user }
      emitAuth('SIGNED_IN', session)
      return { data: { user: body.user, session }, error: null }
    } catch (err) {
      return { data: { user: null, session: null }, error: networkError(err) }
    }
  },

  async signUp(params: { email: string; password: string; options?: { data?: Record<string, unknown> } }) {
    try {
      const body = await postJson<AuthResponse>('/api/auth/signup', {
        email: params.email,
        password: params.password,
        metadata: params.options?.data ?? {},
      })
      return { data: { user: body.user ?? null }, error: body.error ?? null }
    } catch (err) {
      return { data: { user: null }, error: networkError(err) }
    }
  },

  async signOut(): Promise<{ error: DbError | null }> {
    try {
      await postJson('/api/auth/logout', {})
      emitAuth('SIGNED_OUT', null)
      return { error: null }
    } catch (err) {
      return { error: networkError(err) }
    }
  },

  async updateUser(attributes: { email?: string; password?: string }) {
    try {
      const body = await postJson<AuthResponse>('/api/auth/user', attributes)
      if (body.user) emitAuth('USER_UPDATED', { user: body.user })
      return { data: { user: body.user ?? null }, error: body.error ?? null }
    } catch (err) {
      return { data: { user: null }, error: networkError(err) }
    }
  },
}

/* --------------------------------------------------------------- storage */

const storage = {
  from(bucket: string) {
    const base = `/api/storage/${encodeURIComponent(bucket)}`
    return {
      async upload(path: string, file: Blob, options?: { upsert?: boolean; contentType?: string; cacheControl?: string }) {
        const form = new FormData()
        form.append('path', path)
        form.append('upsert', String(options?.upsert ?? false))
        form.append('file', file)
        try {
          const response = await fetch(base, { method: 'POST', credentials: 'same-origin', body: form })
          const body = (await response.json()) as { path?: string; error?: DbError }
          return body.error ? { data: null, error: body.error } : { data: { path: body.path ?? path }, error: null }
        } catch (err) {
          return { data: null, error: networkError(err) }
        }
      },

      async remove(paths: string[]) {
        try {
          const response = await fetch(base, {
            method: 'DELETE',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paths }),
          })
          const body = (await response.json()) as { error?: DbError }
          return body.error ? { data: null, error: body.error } : { data: paths.map((name) => ({ name })), error: null }
        } catch (err) {
          return { data: null, error: networkError(err) }
        }
      },

      /** URL para subir con XHR (progreso). La autoriza la cookie de sesión, no un token en la URL. */
      async createSignedUploadUrl(path: string) {
        return {
          data: { signedUrl: `${base}?path=${encodeURIComponent(path)}`, path, token: '' },
          error: null as DbError | null,
        }
      },

      getPublicUrl(path: string) {
        const encodedPath = path.split('/').map(encodeURIComponent).join('/')
        const origin = typeof window !== 'undefined' ? window.location.origin : ''
        // Misma forma de URL que Supabase Storage: el código existente la parsea con '/storage/v1/object/public/'.
        return { data: { publicUrl: `${origin}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}` } }
      },
    }
  },
}

/* ---------------------------------------------------------------- export */

export const db = {
  from: <T = any[]>(table: string) => new QueryBuilder<T>(table),
  auth,
  storage,
}
