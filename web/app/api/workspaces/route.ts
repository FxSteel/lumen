import { NextRequest, NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/api-utils'
import { getSessionUser } from '@/lib/server/auth'
import { sql } from '@/lib/server/db'

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request)
    if (!user) {
      return createErrorResponse('UNAUTHORIZED', 'No hay una sesión activa.', undefined, 401)
    }

    console.log('[API/WORKSPACES-GET] Fetching workspaces for user:', user.id)

    // Workspaces and roles from workspace_members
    const workspaces = await sql`
      select w.id, w.name, w.slug, m.role, w.created_at
      from workspace_members m
      join workspaces w on w.id = m.workspace_id
      where m.user_id = ${user.id}
      order by m.created_at asc
    `

    console.log('[API/WORKSPACES-GET] ✅ Found', workspaces.length, 'workspaces')

    // Get first workspace as default
    const defaultWorkspaceId = workspaces.length > 0 ? workspaces[0].id : null

    return NextResponse.json({
      workspaces,
      defaultWorkspaceId,
    })

  } catch (error) {
    console.error('[API/WORKSPACES-GET] Error:', error)
    const details = error instanceof Error ? error.message : 'Unknown error'
    return createErrorResponse('SERVER_ERROR', 'Error interno del servidor al obtener workspaces.', details, 500)
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser(request)
    if (!user) {
      return createErrorResponse('UNAUTHORIZED', 'No hay una sesión activa.', undefined, 401)
    }

    const { name } = await request.json()

    console.log('[API/WORKSPACES-POST] Creating workspace for user:', user.id)

    const workspaceName = name || 'My Workspace'
    const slug = (name || 'workspace').toLowerCase().replace(/\s+/g, '-') + '_' + Math.random().toString(36).substr(2, 5)

    const workspace = await sql.begin(async (tx) => {
      const [created] = await tx`
        insert into workspaces (name, slug, owner_id)
        values (${workspaceName}, ${slug}, ${user.id})
        returning id, name, slug, created_at
      `
      // Add user as admin member
      await tx`
        insert into workspace_members (workspace_id, user_id, role)
        values (${created.id}, ${user.id}, 'admin')
      `
      return created
    })

    console.log('[API/WORKSPACES-POST] ✅ Workspace created:', workspace.id)

    return NextResponse.json({
      workspace: {
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        role: 'admin',
        created_at: workspace.created_at,
      },
    })

  } catch (error) {
    console.error('[API/WORKSPACES-POST] Error:', error)
    const details = error instanceof Error ? error.message : 'Unknown error'
    return createErrorResponse('SERVER_ERROR', 'Error interno del servidor al crear un workspace.', details, 500)
  }
}
