import { NextResponse, type NextRequest } from 'next/server'
import { log } from '@/lib/logging/logger'
import { verifyEmail } from '@/features/auth/auth.service'

export const runtime = 'nodejs'

/** 確認メールのリンクの行き先。確認を済ませて、ログイン画面へ送る */
export async function GET(request: NextRequest) {
  const to = (query: string) => NextResponse.redirect(new URL(`/auth/signin?${query}`, request.url))
  try {
    const result = await verifyEmail(request.nextUrl.searchParams.get('token'), new Date())
    if (result === 'verified') return to('verified=1')
    return to(result === 'expired' ? 'error=expired_token' : 'error=invalid_token')
  } catch (err) {
    log.error('api.auth.verifyEmail', err)
    return to('error=verification_failed')
  }
}
