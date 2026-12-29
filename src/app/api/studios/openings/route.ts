import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { listOpenings } from '@/features/studios/openings.service'

export const runtime = 'nodejs'

/** スタジオの1日分の空き。読めなければ openings は null */
export async function GET(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    const params = request.nextUrl.searchParams
    return NextResponse.json({ openings: await listOpenings(user, params.get('studio'), params.get('day'), new Date()) })
  } catch (err) {
    return apiError('api.studios.openings', err)
  }
}
