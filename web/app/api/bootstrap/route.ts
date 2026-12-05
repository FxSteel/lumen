import { NextRequest, NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/api-utils'
import { getSessionUser } from '@/lib/server/auth'
import { sql } from '@/lib/server/db'

/**
 * POST /api/bootstrap
 *
 * Server-side workspace bootstrap for authenticated users.
 * Idempotent operation: safe to call multiple times.
 *
 * Flow:
 * 1. Verify user is authenticated (session cookie)
 * 2. Upsert profile (id, email, full_name, role)
 * 3. Find or create the workspace owned by the user (its settings row is created by trigger)
 * 4. Upsert workspace_members (workspace_id, user_id, role='admin')
 * 5. Return workspace_id and status
 */

/**
 * Generate a URL-safe slug
 */
function generateSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    || `workspace-${Date.now()}`
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser(request)
    if (!user) {
      return createErrorResponse('UNAUTHORIZED', 'No hay una sesión activa.', undefined, 401)
    }

    const userId = user.id
    const fullName = typeof user.user_metadata.full_name === 'string' ? user.user_metadata.full_name : null
    console.log(`[BOOTSTRAP] Starting for user: ${userId}`)

    const workspaceId = await sql.begin(async (tx) => {
      // STEP 1: Upsert Profile
      await tx`
        insert into profiles (id, email, full_name, role)
        values (${userId}, ${user.email}, ${fullName}, 'operator')
        on conflict (id) do update set email = excluded.email
      `

      // STEP 2: Find or create workspace owned by this user
      const [existing] = await tx`select id from workspaces where owner_id = ${userId} limit 1`
      let id = existing?.id as string | undefined

      if (!id) {
        const workspaceName = fullName ? `${fullName}'s Workspace` : 'Workspace'
        const baseSlug = generateSlug(fullName || user.email)
        const [taken] = await tx`select 1 from workspaces where slug = ${baseSlug}`
        const slug = taken ? `${baseSlug}-${Date.now()}` : baseSlug
        const [created] = await tx`
          insert into workspaces (name, slug, owner_id)
          values (${workspaceName}, ${slug}, ${userId})
          returning id
        `
        id = created.id as string
        console.log(`[BOOTSTRAP] ✅ Workspace created: ${id}`)
      }

      // STEP 3: Upsert Workspace Member
      await tx`
        insert into workspace_members (workspace_id, user_id, role)
        values (${id}, ${userId}, 'admin')
        on conflict (workspace_id, user_id) do nothing
      `
      return id
    })

    console.log(`[BOOTSTRAP] ✅ Complete for user: ${userId}`)

    return NextResponse.json(
      {
        success: true,
        workspace_id: workspaceId,
        user_id: userId,
        role: 'admin',
      },
      { status: 200 }
    )
  } catch (error) {
    console.error('[BOOTSTRAP] ❌ Fatal error:', error)
    const details = error instanceof Error ? error.message : 'Unknown error'
    return createErrorResponse('INTERNAL_ERROR', 'Error interno del servidor.', details, 500)
  }
}
