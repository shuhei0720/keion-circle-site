import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { inAppBrowserName, externalBrowserUrl } from '@/lib/in-app-browser'
import { siteBaseUrl } from '@/lib/notifications'
import { getCurrentUser } from '@/lib/session'
import { GoogleSignIn } from '@/features/auth/components/GoogleSignIn'
import { SignUpForm } from '@/features/auth/components/SignUpForm'
import { signUpUrl } from '@/features/members/members.logic'

export const metadata: Metadata = { title: '新規登録' }

export default async function SignUpPage() {
  if (await getCurrentUser()) redirect('/')
  const inApp = inAppBrowserName((await headers()).get('user-agent'))
  return (
    <>
      <h1 className="page-title">新規登録</h1>
      <SignUpForm mailFirst={inApp !== null}>
        <GoogleSignIn
          label="Google で登録"
          hint="パスワードは不要です。名前は Google のものが入ります（あとで変えられます）。"
          className="btn btn-primary"
          callbackUrl="/start"
          inApp={inApp}
          externalHref={externalBrowserUrl(signUpUrl(siteBaseUrl()))}
        />
      </SignUpForm>
      <p style={{ marginTop: 20 }}>
        登録済みの場合は <Link href="/auth/signin">ログイン</Link>
      </p>
    </>
  )
}
