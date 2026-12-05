import { NextRequest, NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/api-utils'
import { getSessionUser } from '@/lib/server/auth'
import { sql } from '@/lib/server/db'

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request)
    if (!user) {
      console.log('[API/WORKSPACES/ACTIVE] No session')
      return createErrorResponse('UNAUTHORIZED', 'No hay una sesión activa.', undefined, 401)
    }

    console.log('[AUTH] session ok - user:', user.id)
    console.log('[WS] fetching active workspace')

    const startTime = Date.now()

    const [row] = await sql`
      select w.id, w.name, w.slug, w.owner_id, m.role
      from workspace_members m
      join workspaces w on w.id = m.workspace_id
      where m.user_id = ${user.id}
      order by m.created_at asc
      limit 1
    `

    // Check if user has any workspaces
    if (!row) {
      console.log('[WS] error', { code: 'NO_WORKSPACE', message: 'User has no workspaces' })
      return createErrorResponse('NO_WORKSPACE', 'El usuario no tiene workspaces asociados.', undefined, 404)
    }

    const workspace = {
      id: row.id,
      name: row.name,
      slug: row.slug,
      role: row.role,
      owner_id: row.owner_id,
    }

    const elapsed = Date.now() - startTime
    console.log('[WS] active workspace loaded', { id: workspace.id, elapsedMs: elapsed })

    return NextResponse.json(
      { workspace },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        }
      }
    )

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    console.error('[API/WORKSPACES/ACTIVE] Error:', errorMessage)
    return createErrorResponse('SERVER_ERROR', 'Error interno del servidor.', errorMessage, 500)
  }
}
