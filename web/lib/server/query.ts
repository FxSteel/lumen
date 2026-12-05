import { sql } from '@/lib/server/db'
import type { DbQuery, DbFilter, DbResult, DbError } from '@/lib/db/types'

/**
 * Ejecuta en Postgres las queries que arma el cliente (`lib/db/client.ts`).
 * Reemplaza PostgREST + RLS de Supabase:
 *  - Solo tablas/operaciones de la whitelist POLICIES.
 *  - Columnas validadas contra information_schema (nunca se interpola texto del cliente sin validar).
 *  - Cada query se acota a los workspaces del usuario (o a su propio user id), igual que la RLS original.
 */

type Action = DbQuery['action']

/** Tablas con columna workspace_id a las que puede apuntar una fila hija o una referencia. */
type WorkspaceTable = 'songs' | 'scenes'

type Scope =
  | { kind: 'workspace'; column: string }                         // fila pertenece a un workspace del usuario
  | { kind: 'child'; column: string; parent: WorkspaceTable }     // fila cuelga de una canción/escena del usuario
  | { kind: 'self'; column: string }                              // fila es del propio usuario

interface Policy {
  scope: Scope
  actions: Action[]
  /** Columnas que el servidor fija siempre al escribir (el cliente no puede falsearlas). */
  forceOnWrite?: (userId: string) => Record<string, unknown>
  /** Otras columnas que, si vienen con valor, deben apuntar a filas de los workspaces del usuario. */
  references?: { column: string; table: WorkspaceTable }[]
}

const POLICIES: Record<string, Policy> = {
  songs: { scope: { kind: 'workspace', column: 'workspace_id' }, actions: ['select', 'insert', 'update', 'delete'] },
  song_slides: { scope: { kind: 'child', column: 'song_id', parent: 'songs' }, actions: ['select', 'insert', 'update', 'delete'] },
  scenes: {
    scope: { kind: 'workspace', column: 'workspace_id' },
    actions: ['select', 'insert', 'update', 'delete'],
    forceOnWrite: (userId) => ({ created_by: userId }),
  },
  scene_items: {
    scope: { kind: 'child', column: 'scene_id', parent: 'scenes' },
    actions: ['select', 'insert', 'update', 'delete'],
    references: [{ column: 'song_id', table: 'songs' }],
  },
  workspace_settings: { scope: { kind: 'workspace', column: 'workspace_id' }, actions: ['select', 'update'] },
  workspaces: { scope: { kind: 'workspace', column: 'id' }, actions: ['select', 'update'] },
  workspace_members: { scope: { kind: 'self', column: 'user_id' }, actions: ['select'] },
  workspace_media: {
    scope: { kind: 'workspace', column: 'workspace_id' },
    actions: ['select', 'insert', 'delete'],
    forceOnWrite: (userId) => ({ uploaded_by: userId }),
  },
  user_profiles: { scope: { kind: 'self', column: 'user_id' }, actions: ['select', 'insert', 'update', 'upsert'] },
  profiles: { scope: { kind: 'self', column: 'id' }, actions: ['select'] },
}

interface ColumnInfo {
  type: string // data_type de information_schema
}

const columnCache = new Map<string, Map<string, ColumnInfo>>()

async function getColumns(table: string): Promise<Map<string, ColumnInfo>> {
  const cached = columnCache.get(table)
  if (cached) return cached
  const rows = await sql`
    select column_name, data_type from information_schema.columns
    where table_schema = 'public' and table_name = ${table}
  `
  const columns = new Map(rows.map((r) => [r.column_name as string, { type: r.data_type as string }]))
  columnCache.set(table, columns)
  return columns
}

class QueryError extends Error {
  constructor(message: string, public code: string, public status = 400) {
    super(message)
  }
}

const quoteIdent = (name: string) => `"${name}"`

function assertColumn(columns: Map<string, ColumnInfo>, table: string, column: string): string {
  if (!columns.has(column)) {
    throw new QueryError(`column ${table}.${column} does not exist`, '42703')
  }
  return quoteIdent(column)
}

function parseColumnList(columns: Map<string, ColumnInfo>, table: string, list: string | undefined): string {
  const trimmed = (list ?? '*').trim()
  if (trimmed === '' || trimmed === '*') return '*'
  return trimmed
    .split(',')
    .map((c) => assertColumn(columns, table, c.trim()))
    .join(', ')
}

class Params {
  values: unknown[] = []
  constructor(private columns: Map<string, ColumnInfo>) {}

  add(value: unknown, column?: string): string {
    const info = column ? this.columns.get(column) : undefined
    let v = value
    if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
      // jsonb/json (typography, stage_element_order): se envía como texto JSON y Postgres lo castea.
      if (!info || (info.type !== 'jsonb' && info.type !== 'json')) {
        throw new QueryError(`invalid value for column ${column ?? '?'}`, '22P02')
      }
      v = JSON.stringify(v)
    }
    this.values.push(v)
    return `$${this.values.length}`
  }

  list(values: unknown[], column: string): string {
    return values.map((v) => this.add(v, column)).join(', ')
  }
}

function filterToSql(f: DbFilter, table: string, columns: Map<string, ColumnInfo>, params: Params): string {
  const col = assertColumn(columns, table, f.column)
  switch (f.op) {
    case 'eq': return `${col} = ${params.add(f.value, f.column)}`
    case 'neq': return `${col} <> ${params.add(f.value, f.column)}`
    case 'gt': return `${col} > ${params.add(f.value, f.column)}`
    case 'gte': return `${col} >= ${params.add(f.value, f.column)}`
    case 'lt': return `${col} < ${params.add(f.value, f.column)}`
    case 'lte': return `${col} <= ${params.add(f.value, f.column)}`
    case 'in': {
      const values = Array.isArray(f.value) ? f.value : []
      return values.length === 0 ? 'false' : `${col} in (${params.list(values, f.column)})`
    }
    case 'is': {
      if (f.value === null) return `${col} is null`
      if (f.value === true) return `${col} is true`
      if (f.value === false) return `${col} is false`
      throw new QueryError(`invalid value for is(${f.column})`, '22P02')
    }
    default:
      throw new QueryError(`unsupported filter ${(f as DbFilter).op}`, 'PGRST100')
  }
}

/** Condición SQL que limita las filas visibles/modificables por el usuario. */
function scopeCondition(scope: Scope, userId: string, workspaceIds: string[], params: Params): string {
  const col = quoteIdent(scope.column)
  if (scope.kind === 'self') return `${col} = ${params.add(userId)}`
  if (workspaceIds.length === 0) return 'false'
  const wsList = workspaceIds.map((id) => params.add(id)).join(', ')
  if (scope.kind === 'workspace') return `${col} in (${wsList})`
  return `${col} in (select id from ${quoteIdent(scope.parent)} where workspace_id in (${wsList}))`
}

/** Falla si algún id no corresponde a una fila de `table` dentro de los workspaces del usuario. */
async function assertIdsInWorkspaces(table: WorkspaceTable, ids: unknown[], workspaceIds: string[]) {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return
  if (!unique.every((id) => typeof id === 'string')) {
    throw new QueryError('new row violates row-level security policy', '42501', 403)
  }
  const found = workspaceIds.length === 0 ? [] : await sql`
    select id from ${sql(table)} where id in ${sql(unique as string[])} and workspace_id in ${sql(workspaceIds)}
  `
  if (found.length !== unique.length) {
    throw new QueryError('new row violates row-level security policy', '42501', 403)
  }
}

/** Valida que las filas a escribir caigan dentro del alcance del usuario. */
async function assertRowsInScope(scope: Scope, rows: Record<string, unknown>[], userId: string, workspaceIds: string[]) {
  if (scope.kind === 'self') {
    for (const row of rows) row[scope.column] = userId
    return
  }
  const values = rows.map((r) => r[scope.column]).filter((v) => v !== undefined)
  if (values.length !== rows.length) {
    throw new QueryError(`${scope.column} is required`, '23502')
  }
  if (scope.kind === 'workspace') {
    if (!values.every((v) => typeof v === 'string' && workspaceIds.includes(v))) {
      throw new QueryError('new row violates row-level security policy', '42501', 403)
    }
    return
  }
  await assertIdsInWorkspaces(scope.parent, values, workspaceIds)
}

async function assertReferencesInScope(policy: Policy, rows: Record<string, unknown>[], workspaceIds: string[]) {
  for (const ref of policy.references ?? []) {
    const ids = rows.map((r) => r[ref.column]).filter((v) => v !== undefined && v !== null)
    await assertIdsInWorkspaces(ref.table, ids, workspaceIds)
  }
}

export async function executeQuery(query: DbQuery, userId: string, workspaceIds: string[]): Promise<DbResult> {
  try {
    const policy = POLICIES[query.table]
    if (!policy) throw new QueryError(`relation ${query.table} is not accessible`, '42P01', 403)
    if (!policy.actions.includes(query.action)) {
      throw new QueryError(`${query.action} not allowed on ${query.table}`, '42501', 403)
    }

    const table = query.table
    const columns = await getColumns(table)
    const params = new Params(columns)
    const tableSql = quoteIdent(table)

    // Alcance del usuario + filtros del cliente (no aplica a insert/upsert).
    const buildWhere = () => {
      const parts = [
        scopeCondition(policy.scope, userId, workspaceIds, params),
        ...(query.filters ?? []).map((f) => filterToSql(f, table, columns, params)),
      ]
      return `where ${parts.map((p) => `(${p})`).join(' and ')}`
    }
    const returningSql = query.returning ? ` returning ${parseColumnList(columns, table, query.columns)}` : ''

    let text: string

    if (query.action === 'select') {
      const orderSql = (query.order ?? []).length
        ? ` order by ${query.order!.map((o) => `${assertColumn(columns, table, o.column)} ${o.ascending === false ? 'desc' : 'asc'}`).join(', ')}`
        : ''
      const limitSql = typeof query.limit === 'number' ? ` limit ${Math.max(0, Math.floor(query.limit))}` : ''
      text = `select ${parseColumnList(columns, table, query.columns)} from ${tableSql} ${buildWhere()}${orderSql}${limitSql}`
    } else if (query.action === 'delete') {
      text = `delete from ${tableSql} ${buildWhere()}${returningSql}`
    } else if (query.action === 'update') {
      // Las columnas que fija el servidor (autor, uploaded_by) no se pueden cambiar después.
      const values = { ...(query.values as Record<string, unknown>) }
      for (const forced of Object.keys(policy.forceOnWrite?.(userId) ?? {})) delete values[forced]
      if (values[policy.scope.column] !== undefined) {
        await assertRowsInScope(policy.scope, [values], userId, workspaceIds)
      }
      await assertReferencesInScope(policy, [values], workspaceIds)
      const keys = Object.keys(values)
      if (keys.length === 0) throw new QueryError('empty update', 'PGRST100')
      const setSql = keys.map((k) => `${assertColumn(columns, table, k)} = ${params.add(values[k], k)}`).join(', ')
      text = `update ${tableSql} set ${setSql} ${buildWhere()}${returningSql}`
    } else {
      // insert / upsert
      const rawRows = Array.isArray(query.values) ? query.values : [query.values]
      const rows = rawRows.map((r) => ({ ...(r as Record<string, unknown>), ...policy.forceOnWrite?.(userId) }))
      if (rows.length === 0) return { data: query.returning ? [] : null, error: null }
      await assertRowsInScope(policy.scope, rows, userId, workspaceIds)
      await assertReferencesInScope(policy, rows, workspaceIds)

      const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))]
      keys.forEach((k) => assertColumn(columns, table, k))
      // Columna ausente en una fila -> DEFAULT (como PostgREST con missing=default).
      const valuesSql = rows
        .map((r) => `(${keys.map((k) => (k in r ? params.add(r[k], k) : 'default')).join(', ')})`)
        .join(', ')
      let conflictSql = ''
      if (query.action === 'upsert') {
        const conflictCols = (query.onConflict ?? policy.scope.column).split(',').map((c) => c.trim())
        conflictCols.forEach((c) => assertColumn(columns, table, c))
        const updateCols = keys.filter((k) => !conflictCols.includes(k))
        conflictSql = ` on conflict (${conflictCols.map(quoteIdent).join(', ')}) ` +
          (updateCols.length ? `do update set ${updateCols.map((k) => `${quoteIdent(k)} = excluded.${quoteIdent(k)}`).join(', ')}` : 'do nothing')
      }
      text = `insert into ${tableSql} (${keys.map(quoteIdent).join(', ')}) values ${valuesSql}${conflictSql}${returningSql}`
    }

    const result = await sql.unsafe(text, params.values as never[])
    const rows = [...result] as Record<string, unknown>[]
    const data = query.action === 'select' || query.returning ? rows : null
    return { data, error: null }
  } catch (err) {
    return { data: null, error: toDbError(err) }
  }
}

function toDbError(err: unknown): DbError {
  if (err instanceof QueryError) return { message: err.message, code: err.code, details: null, hint: null }
  const pg = err as { message?: string; code?: string; detail?: string; hint?: string }
  return {
    message: pg.message ?? 'Unknown database error',
    code: pg.code ?? 'UNKNOWN',
    details: pg.detail ?? null,
    hint: pg.hint ?? null,
  }
}
