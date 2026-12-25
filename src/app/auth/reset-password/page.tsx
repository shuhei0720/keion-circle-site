import type { Metadata } from 'next'
import Link from 'next/link'
import { ResetPasswordForm } from '@/features/auth/components/PasswordForms'
import { isResetTokenUsable } from '@/features/auth/auth.service'

export const metadata: Metadata = { title: '新しいパスワードの設定', referrer: 'no-referrer' }

type Props = { searchParams: Promise<{ token?: string }> }

export default async function ResetPasswordPage({ searchParams }: Props) {
  const { token } = await searchParams
  const usable = await isResetTokenUsable(token, new Date())
  return (
    <>
      <h1 className="page-title">新しいパスワードの設定</h1>
      {usable && token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <p className="note-error" role="alert">
          このリンクは無効か、期限が切れています。 <Link href="/auth/forgot-password">もう一度、再設定のメールを送る</Link>
        </p>
      )}
    </>
  )
}
