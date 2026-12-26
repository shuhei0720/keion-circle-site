import type { Metadata } from 'next'
import Link from 'next/link'
import { SetPasswordForm } from '@/features/auth/components/PasswordForms'
import { findLinkOwner } from '@/features/auth/auth.service'

// referrer の理由は、登録の完了の画面（verify-email）と同じ
export const metadata: Metadata = { title: '新しいパスワードの設定', referrer: 'strict-origin' }

type Props = { searchParams: Promise<{ token?: string }> }

export default async function ResetPasswordPage({ searchParams }: Props) {
  const { token } = await searchParams
  const email = await findLinkOwner('reset', token, new Date())
  return (
    <>
      <h1 className="page-title">新しいパスワードの設定</h1>
      {email && token ? (
        <SetPasswordForm token={token} email={email} purpose="reset" />
      ) : (
        <p className="note-error" role="alert">
          リンクが無効か期限切れです。 <Link href="/auth/forgot-password">再設定のメールを送り直す</Link>
        </p>
      )}
    </>
  )
}
