import { NextRequest, NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/api-utils'
import { getSessionUser } from '@/lib/server/auth'
import { sql } from '@/lib/server/db'

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req)
    if (!user) {
      console.error('[WORKSPACES] No session')
      return createErrorResponse('UNAUTHORIZED', 'No hay una sesión activa.', undefined, 401)
    }

    console.log(`[WORKSPACES] Fetching workspaces for user: ${user.id}`)

    // Workspaces where user is a member
    const workspaces = await sql`
      select w.* from workspaces w
      where w.id in (select workspace_id from workspace_members where user_id = ${user.id})
    `

    console.log(`[WORKSPACES] ✅ Returning ${workspaces.length} workspaces`)
    return NextResponse.json({ workspaces })
  } catch (error) {
    console.error('[WORKSPACES] Fatal error:', error)
    const details = error instanceof Error ? error.message : 'Unknown error'
    return createErrorResponse('SERVER_ERROR', 'Error interno del servidor al obtener workspaces.', details, 500)
  }
}
