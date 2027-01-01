import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { inAppBrowserName, externalBrowserUrl } from '@/lib/in-app-browser'
import { siteBaseUrl } from '@/lib/notifications'
import { getCurrentUser } from '@/lib/session'
import { GoogleSignIn } from '@/features/auth/components/GoogleSignIn'
import { SignInForm } from '@/features/auth/components/SignInForm'
import { safeReturnPath } from '@/features/auth/auth.logic'

export const metadata: Metadata = { title: 'ログイン' }

type Props = { searchParams: Promise<{ callbackUrl?: string; registered?: string; reset?: string; error?: string }> }

/** メールのリンクなどから戻ってきたときに出す案内 */
function notice(params: Awaited<Props['searchParams']>): { kind: 'ok' | 'error'; text: string } | null {
  if (params.registered) return { kind: 'ok', text: '登録しました。ログインしてください。' }
  if (params.reset) return { kind: 'ok', text: 'パスワードを変更しました。新しいパスワードでログインしてください。' }
  if (params.error) return { kind: 'error', text: 'ログインできませんでした。やり直してください。' }
  return null
}

export default async function SignInPage({ searchParams }: Props) {
  const params = await searchParams
  const callbackUrl = safeReturnPath(params.callbackUrl)
  if (await getCurrentUser()) redirect(callbackUrl)
  const message = notice(params)
  const inApp = inAppBrowserName((await headers()).get('user-agent'))
  // 新規登録と同じ並び（Google が先）。アプリの中の画面では Google を使えないので、メールアドレスを先にする
  const google = (
    <>
      <h2 className="section-title">Google アカウントでログイン</h2>
      <GoogleSignIn
        label="Google でログイン"
        hint="初回は自動で登録されます。"
        callbackUrl={callbackUrl}
        inApp={inApp}
        externalHref={externalBrowserUrl(`${siteBaseUrl()}/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`)}
      />
    </>
  )
  const mail = (
    <>
      <h2 className="section-title">メールアドレスでログイン</h2>
      <SignInForm callbackUrl={callbackUrl} />
    </>
  )
  return (
    <>
      <h1 className="page-title">ログイン</h1>
      {message && (
        <p className={message.kind === 'ok' ? 'note' : 'note-error'} role={message.kind === 'ok' ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}
      {inApp ? mail : google}
      {inApp ? google : mail}
      <p style={{ marginTop: 20 }}>
        登録していない場合は <Link href="/auth/signup">新規登録</Link>
      </p>
    </>
  )
}
