import type { Metadata } from 'next'
import { ForgotPasswordForm } from '@/features/auth/components/PasswordForms'

export const metadata: Metadata = { title: 'パスワードの再設定' }

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="page-title">パスワードの再設定</h1>
      <p style={{ marginBottom: 12 }}>登録したメールアドレスに再設定用のメールを送ります。</p>
      <ForgotPasswordForm />
    </>
  )
}
