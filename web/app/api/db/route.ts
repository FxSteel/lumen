import { NextRequest, NextResponse } from 'next/server'
import { getMemberWorkspaceIds, getSessionUser } from '@/lib/server/auth'
import { executeQuery } from '@/lib/server/query'
import type { DbQuery } from '@/lib/db/types'

/**
 * POST /api/db
 * Ejecuta una query del cliente de datos (`lib/db/client.ts`) contra PostgreSQL,
 * acotada a los workspaces del usuario de la sesión. Reemplaza PostgREST + RLS.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser(request)
  if (!user) {
    return NextResponse.json(
      { data: null, error: { message: 'Not authenticated', code: 'UNAUTHORIZED', details: null, hint: null } },
      { status: 401 }
    )
  }

  let query: DbQuery
  try {
    query = (await request.json()) as DbQuery
  } catch {
    return NextResponse.json(
      { data: null, error: { message: 'Invalid JSON body', code: 'PGRST100', details: null, hint: null } },
      { status: 400 }
    )
  }

  const workspaceIds = await getMemberWorkspaceIds(user.id)
  const result = await executeQuery(query, user.id, workspaceIds)
  return NextResponse.json(result, { status: result.error ? 400 : 200 })
}
