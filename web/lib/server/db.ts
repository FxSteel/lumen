import postgres from 'postgres'

/**
 * Conexión única a PostgreSQL (Dokploy en prod, Postgres local en dev).
 * Solo servidor: nunca importar desde componentes 'use client'.
 */

const databaseUrl = process.env.DATABASE_URL

if (!databaseUrl) {
  throw new Error('Missing DATABASE_URL environment variable')
}

const globalForDb = globalThis as unknown as { lumenSql?: postgres.Sql }

// numeric e int8 llegan como string por defecto; PostgREST los devolvía como número
// y el código de la app los trata como number (line_height, letter_spacing, size_bytes).
const toNumber = { to: 1700, from: [20, 1700], serialize: (v: number) => String(v), parse: (v: string) => Number(v) }

export const sql: postgres.Sql =
  globalForDb.lumenSql ??
  postgres(databaseUrl, {
    max: 10,
    idle_timeout: 30,
    types: { lumenNumber: toNumber },
  })

// En dev, Next recarga módulos: reutilizar el pool evita agotar conexiones.
if (process.env.NODE_ENV !== 'production') globalForDb.lumenSql = sql
