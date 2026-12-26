import type { Metadata } from 'next'
import Link from 'next/link'
import { SetPasswordForm } from '@/features/auth/components/PasswordForms'
import { findLinkOwner } from '@/features/auth/auth.service'

// リンクの値を、ほかのサイトへ送らない（送るのはサイトの住所だけ）。no-referrer にすると、画面の準備が終わる前の送信を Next.js が断り、
// このあと開いた YouTube も再生できなくなる
export const metadata: Metadata = { title: '登録の完了', referrer: 'strict-origin' }

type Props = { searchParams: Promise<{ token?: string }> }

/** 確認メールのリンクの行き先。パスワードを決めると、登録が終わってログインした状態になる */
export default async function VerifyEmailPage({ searchParams }: Props) {
  const { token } = await searchParams
  const email = await findLinkOwner('verify', token, new Date())
  return (
    <>
      <h1 className="page-title">登録の完了</h1>
      {email && token ? (
        <>
          <p className="note" role="status">
            ログインに使うパスワードを決めてください。
          </p>
          <SetPasswordForm token={token} email={email} purpose="signup" />
        </>
      ) : (
        <p className="note-error" role="alert">
          リンクが無効か期限切れです。 <Link href="/auth/signup">新規登録</Link>からやり直してください（同じメールアドレスで登録できます）。
        </p>
      )}
    </>
  )
}
