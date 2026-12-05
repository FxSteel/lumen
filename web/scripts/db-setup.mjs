#!/usr/bin/env node
/**
 * Prepara una base PostgreSQL para Lumen (local o Dokploy). Idempotente.
 *
 *   DATABASE_URL=postgres://... LUMEN_ADMIN_EMAIL=... [LUMEN_ADMIN_PASSWORD=...] node scripts/db-setup.mjs
 *
 * 1. Si no existe `songs` aplica migration/01_schema.sql; si está vacía, 02_data.sql (canciones migradas de Supabase).
 * 2. Aplica migration/03_app_schema.sql (workspaces, settings, media, auth propio) y 04_scenes.sql (escenas).
 * 3. Asegura el workspace original de las canciones y su dueño como usuario admin, con los MISMOS ids
 *    que tenían en Supabase, para que las 80 canciones queden visibles al iniciar sesión.
 *    Si no se pasa LUMEN_ADMIN_PASSWORD se genera una y se imprime una sola vez.
 */

import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import postgres from 'postgres'

const scrypt = promisify(scryptCallback)
const migrationDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migration')

// Ids originales en Supabase (ver migration/02_data.sql: songs.workspace_id / songs.created_by).
const WORKSPACE_ID = 'ae10fc73-23af-480e-a5ce-ef4e4272aafb'
const OWNER_ID = 'a1a391af-a8c1-4e34-be3e-387fc1a553aa'

const databaseUrl = process.env.DATABASE_URL
const adminEmail = process.env.LUMEN_ADMIN_EMAIL
if (!databaseUrl || !adminEmail) {
  console.error('Uso: DATABASE_URL=... LUMEN_ADMIN_EMAIL=... [LUMEN_ADMIN_PASSWORD=...] node scripts/db-setup.mjs')
  process.exit(1)
}

// Mismo formato que lib/server/auth.ts (hashPassword).
async function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, 64)
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })

async function applyFile(name, { transaction = false } = {}) {
  const raw = await readFile(path.join(migrationDir, name), 'utf8')
  // pg_dump 17.6+ agrega metacomandos de psql (\restrict / \unrestrict) que el driver no entiende.
  const text = raw.split('\n').filter((line) => !line.startsWith('\\')).join('\n')
  if (transaction) await sql.begin((tx) => tx.unsafe(text).simple())
  else await sql.unsafe(text).simple()
  // Los dumps de pg_dump vacían search_path para toda la sesión.
  await sql`reset search_path`
  console.log(`✓ ${name}`)
}

try {
  const [{ exists }] = await sql`select to_regclass('public.songs') is not null as exists`
  if (!exists) await applyFile('01_schema.sql')
  else console.log('• songs ya existe: se omite 01_schema.sql')

  const [{ count }] = await sql`select count(*)::int as count from songs`
  if (count === 0) await applyFile('02_data.sql', { transaction: true })
  else console.log(`• songs ya tiene ${count} filas: se omite 02_data.sql`)
  await applyFile('03_app_schema.sql')
  await applyFile('04_scenes.sql')

  let generatedPassword = null
  const [owner] = await sql`select id, email from app_users where id = ${OWNER_ID}`
  if (!owner) {
    const password = process.env.LUMEN_ADMIN_PASSWORD || (generatedPassword = randomBytes(12).toString('base64url'))
    await sql`
      insert into app_users (id, email, password_hash, user_metadata)
      values (${OWNER_ID}, ${adminEmail}, ${await hashPassword(password)}, ${sql.json({ full_name: 'Admin' })})
    `
    console.log(`✓ usuario admin creado: ${adminEmail}`)
  } else {
    console.log(`• usuario admin ya existe: ${owner.email} (contraseña sin cambios)`)
  }

  await sql`
    insert into profiles (id, email, full_name, role)
    select id, email, user_metadata->>'full_name', 'admin' from app_users where id = ${OWNER_ID}
    on conflict (id) do nothing
  `
  await sql`
    insert into workspaces (id, name, slug, owner_id)
    values (${WORKSPACE_ID}, 'Lumen', 'lumen', ${OWNER_ID})
    on conflict (id) do nothing
  `
  // El trigger crea settings solo en inserts nuevos; esto cubre workspaces preexistentes.
  await sql`insert into workspace_settings (workspace_id) values (${WORKSPACE_ID}) on conflict do nothing`
  await sql`
    insert into workspace_members (workspace_id, user_id, role)
    values (${WORKSPACE_ID}, ${OWNER_ID}, 'admin')
    on conflict (workspace_id, user_id) do nothing
  `

  const [counts] = await sql`
    select (select count(*) from songs)::int as songs, (select count(*) from song_slides)::int as slides
  `
  console.log(`✓ listo: ${counts.songs} canciones, ${counts.slides} diapositivas`)
  if (generatedPassword) {
    console.log(`\n  Login → ${adminEmail} / ${generatedPassword}\n  (guárdala; no se vuelve a mostrar)\n`)
  }
} catch (err) {
  console.error('✗ db-setup falló:', err.message)
  process.exitCode = 1
} finally {
  await sql.end()
}
