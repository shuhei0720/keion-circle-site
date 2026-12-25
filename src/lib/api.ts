// route.ts の共通処理。
import { NextResponse } from 'next/server'
import { AppError, ForbiddenError, NotFoundError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { getCurrentUser, type Actor } from '@/lib/session'

/** エラーを HTTP の応答にする。利用者向けの文面だけを返し、詳細は記録に残す */
export function apiError(name: string, err: unknown): NextResponse {
  if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 })
  if (err instanceof NotFoundError) return NextResponse.json({ error: err.message }, { status: 404 })
  if (err instanceof AppError) return NextResponse.json({ error: err.message }, { status: 400 })
  log.error(name, err)
  return NextResponse.json({ error: 'うまく処理できませんでした。時間をおいて、もう一度お試しください。' }, { status: 500 })
}

/** ログイン中の利用者を返す。未ログインなら 401 の応答を返す */
export async function apiUser(): Promise<{ user: Actor; response?: undefined } | { user?: undefined; response: NextResponse }> {
  const user = await getCurrentUser()
  if (!user) return { response: NextResponse.json({ error: 'ログインが必要です' }, { status: 401 }) }
  return { user }
}
