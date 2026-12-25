import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/session'
import { SignUpForm } from '@/features/auth/components/SignUpForm'

export const metadata: Metadata = { title: '新規登録' }

export default async function SignUpPage() {
  if (await getCurrentUser()) redirect('/')
  return (
    <>
      <h1 className="page-title">新規登録</h1>
      <SignUpForm />
      <p style={{ marginTop: 20 }}>
        登録済みの方は <Link href="/auth/signin">ログイン</Link> へ。
      </p>
    </>
  )
}
