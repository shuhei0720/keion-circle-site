import type { Metadata } from 'next'
import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { AvatarPicker } from '@/features/members/components/AvatarPicker'
import { ProfileForm } from '@/features/members/components/ProfileForm'
import { getOwnProfile } from '@/features/members/members.service'

export const metadata: Metadata = { title: 'マイページ' }

export default async function ProfilePage() {
  const user = await requireUser('/profile')
  const profile = await getOwnProfile(user)
  return (
    <>
      <h1 className="page-title">マイページ</h1>
      <p className="meta" style={{ textAlign: 'right' }}>
        <Link href={`/users/${user.id}`}>ほかのメンバーからの見え方を確認する »</Link>
      </p>

      <h2 className="section-title">アイコン</h2>
      <AvatarPicker url={profile.avatarUrl} name={profile.name} />

      <h2 className="section-title">プロフィール</h2>
      <ProfileForm profile={profile} />
    </>
  )
}
