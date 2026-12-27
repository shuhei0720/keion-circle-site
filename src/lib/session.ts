// ログイン中の利用者を取り出す。画面（Server Component）と Server Action の両方から使う。
import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { isAdminRole } from '@/lib/roles'

/** 操作する人。service の第1引数に渡す */
export type Actor = {
  id: string
  role: string
  name: string | null
}

/** ログイン中の利用者。未ログインなら null。同じリクエストの中では1回だけ問い合わせる */
export const getCurrentUser = cache(async (): Promise<Actor | null> => {
  const session = await auth()
  const user = session?.user
  if (!user?.id) return null
  return { id: user.id, role: user.role ?? 'member', name: user.name ?? null }
})

/** ログインの印（Cookie）があるか。あっても、期限切れやデータベースの不調で、ログインしていない扱いになることがある */
export async function hasLoginCookie(): Promise<boolean> {
  return (await cookies()).getAll().some(({ name }) => name.includes('next-auth.session-token'))
}

/** ログインを要求する。未ログインならログイン画面へ送り、ログイン後に returnTo へ戻す */
export async function requireUser(returnTo = '/'): Promise<Actor> {
  const user = await getCurrentUser()
  if (!user) redirect(`/auth/signin?callbackUrl=${encodeURIComponent(returnTo)}`)
  return user
}

/** 管理者以上を要求する。メンバーはホームへ送る */
export async function requireAdminUser(returnTo = '/'): Promise<Actor> {
  const user = await requireUser(returnTo)
  if (!isAdminRole(user.role)) redirect('/')
  return user
}
