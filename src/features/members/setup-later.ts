// ホームの「通知: 未設定」を出すかどうか。「今はしない」で隠した印は、端末ごとに、クッキーで覚える（サーバー専用）。
import { cookies } from 'next/headers'
import { siteBaseUrl } from '@/lib/notifications'
import type { PushSetup } from './members.types'

const SETUP_LATER_COOKIE = 'setup-later'
const HIDDEN_SECONDS = 30 * 24 * 60 * 60

/** どの端末にも通知を入れていない人に出す */
export async function isSetupLeft({ endpoints }: PushSetup): Promise<boolean> {
  return endpoints.length === 0 && !(await cookies()).has(SETUP_LATER_COOKIE)
}

export async function hideSetup(): Promise<void> {
  const jar = await cookies()
  jar.set(SETUP_LATER_COOKIE, '1', { httpOnly: true, secure: siteBaseUrl().startsWith('https:'), sameSite: 'lax', path: '/', maxAge: HIDDEN_SECONDS })
}
