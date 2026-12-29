import type { Metadata } from 'next'
import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { KeepInput } from '@/components/KeepInput'
import { AvatarPicker } from '@/features/members/components/AvatarPicker'
import { ProfileForm } from '@/features/members/components/ProfileForm'
import { PushSettings } from '@/features/members/components/PushSettings'
import { getOwnProfile } from '@/features/members/members.service'
import { getPushSettings } from '@/features/members/push.service'
import { getCalendarUrl } from '@/features/schedule/calendar.service'
import { CalendarSubscribe } from '@/features/schedule/components/CalendarSubscribe'
import { renewCalendarUrlAction } from '@/features/schedule/schedule.actions'
import { SignOutButton } from '@/features/shell/components/SignOutButton'

export const metadata: Metadata = { title: 'マイページ' }

export default async function ProfilePage() {
  const user = await requireUser('/profile')
  const profile = await getOwnProfile(user)
  const push = await getPushSettings(user)
  const calendarUrl = await getCalendarUrl(user)
  return (
    <>
      <h1 className="page-title">マイページ</h1>
      <p className="meta" style={{ textAlign: 'right' }}>
        <Link href={`/users/${user.id}/songs`}>自分の演奏 »</Link>
        <span className="sep">|</span>
        <Link href={`/users/${user.id}`}>自分のプロフィールを見る »</Link>
      </p>

      <h2 className="section-title">アイコン</h2>
      <AvatarPicker url={profile.avatarUrl} name={profile.name} />

      <h2 className="section-title">プロフィール</h2>
      <KeepInput name="profile" userId={user.id} notice="edit">
        <ProfileForm profile={profile} />
      </KeepInput>

      <PushSettings {...push} />

      <CalendarSubscribe url={calendarUrl} renewAction={renewCalendarUrlAction} />

      <SignOutButton />
    </>
  )
}
