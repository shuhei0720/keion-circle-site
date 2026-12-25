import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/session'
import { SignInForm } from '@/features/auth/components/SignInForm'
import { safeReturnPath } from '@/features/auth/auth.logic'

export const metadata: Metadata = { title: 'ログイン' }

type Props = { searchParams: Promise<{ callbackUrl?: string; verified?: string; reset?: string; error?: string }> }

/** メールのリンクなどから戻ってきたときに出す案内 */
function notice(params: Awaited<Props['searchParams']>): { kind: 'ok' | 'error'; text: string } | null {
  if (params.verified) return { kind: 'ok', text: 'メールアドレスの確認が終わりました。ログインしてください。' }
  if (params.reset) return { kind: 'ok', text: 'パスワードを変更しました。新しいパスワードでログインしてください。' }
  if (params.error === 'expired_token') return { kind: 'error', text: '確認メールのリンクの期限が切れています。ログインを試すと、確認メールを送り直せます。' }
  if (params.error === 'invalid_token') return { kind: 'error', text: 'このリンクは使えません。すでに確認が済んでいるか、リンクが古い可能性があります。' }
  if (params.error) return { kind: 'error', text: 'ログインできませんでした。もう一度お試しください。' }
  return null
}

export default async function SignInPage({ searchParams }: Props) {
  const params = await searchParams
  const callbackUrl = safeReturnPath(params.callbackUrl)
  if (await getCurrentUser()) redirect(callbackUrl)
  const message = notice(params)
  return (
    <>
      <h1 className="page-title">ログイン</h1>
      {message && (
        <p className={message.kind === 'ok' ? 'note' : 'note-error'} role={message.kind === 'ok' ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}
      <SignInForm callbackUrl={callbackUrl} />
      <p style={{ marginTop: 20 }}>
        はじめての方は <Link href="/auth/signup">新規登録</Link> へ。
      </p>
    </>
  )
}
