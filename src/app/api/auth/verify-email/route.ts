import { NextResponse, type NextRequest } from 'next/server'

/**
 * 以前の確認メールのリンクの行き先。いまは /auth/verify-email でパスワードを決めて登録を完了する。
 * 古いメールを開いた人が行き止まりにならないよう、新しい画面へ送るだけにしている（ここでは何も更新しない）。
 */
export function GET(request: NextRequest) {
  const url = new URL('/auth/verify-email', request.url)
  const token = request.nextUrl.searchParams.get('token')
  if (token && /^[a-f0-9]{64}$/.test(token)) url.searchParams.set('token', token)
  return NextResponse.redirect(url)
}
