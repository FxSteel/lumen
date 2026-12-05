/** Contrato entre el cliente de datos (`lib/db/client.ts`) y `/api/db`. */

export type DbFilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'is'

export interface DbFilter {
  op: DbFilterOp
  column: string
  value: unknown
}

export interface DbQuery {
  table: string
  action: 'select' | 'insert' | 'update' | 'upsert' | 'delete'
  /** Lista de columnas ('*' o 'a, b, c') para select o returning. */
  columns?: string
  /** En mutaciones: devolver las filas afectadas (equivale a encadenar `.select()`). */
  returning?: boolean
  values?: Record<string, unknown> | Record<string, unknown>[]
  onConflict?: string
  filters?: DbFilter[]
  order?: { column: string; ascending?: boolean }[]
  limit?: number
}

/** Misma forma que PostgrestError, para no tocar el manejo de errores existente. */
export interface DbError {
  message: string
  code: string
  details: string | null
  hint: string | null
}

export interface DbResult<T = Record<string, unknown>[]> {
  data: T | null
  error: DbError | null
}
