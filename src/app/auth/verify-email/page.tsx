import type { Metadata } from 'next'
import Link from 'next/link'
import { SetPasswordForm } from '@/features/auth/components/PasswordForms'
import { isLinkUsable } from '@/features/auth/auth.service'

// リンクの値を、ほかのサイトへ送らない
export const metadata: Metadata = { title: '登録の完了', referrer: 'no-referrer' }

type Props = { searchParams: Promise<{ token?: string }> }

/** 確認メールのリンクの行き先。パスワードを決めると、登録が終わってログインした状態になる */
export default async function VerifyEmailPage({ searchParams }: Props) {
  const { token } = await searchParams
  const usable = await isLinkUsable('verify', token, new Date())
  return (
    <>
      <h1 className="page-title">登録の完了</h1>
      {usable && token ? (
        <>
          <p className="note" role="status">
            メールアドレスを確認できました。最後に、ログインに使うパスワードを決めてください。
          </p>
          <SetPasswordForm token={token} purpose="signup" />
        </>
      ) : (
        <p className="note-error" role="alert">
          このリンクは無効か、期限が切れています。 <Link href="/auth/signup">もう一度、新規登録から</Link>やり直してください（同じメールアドレスで登録し直せます）。
        </p>
      )}
    </>
  )
}
