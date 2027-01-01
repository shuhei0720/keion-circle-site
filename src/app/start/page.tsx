import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { externalBrowserUrl, inAppBrowserName } from '@/lib/in-app-browser'
import { siteBaseUrl } from '@/lib/notifications'
import { requireUser } from '@/lib/session'
import { OpenInBrowser } from '@/components/OpenInBrowser'
import { DeviceSetup } from '@/features/members/components/DeviceSetup'
import { displayName } from '@/features/members/members.types'
import { getPushSettings } from '@/features/members/push.service'
import { isSetupLeft } from '@/features/members/setup-later'

export const metadata: Metadata = { title: 'はじめの設定' }

export default async function StartPage() {
  const user = await requireUser('/start')
  const push = await getPushSettings(user)
  const inApp = inAppBrowserName((await headers()).get('user-agent'))
  return (
    <>
      <h1 className="page-title">はじめの設定</h1>
      {inApp ? (
        <OpenInBrowser inApp={inApp} href={externalBrowserUrl(`${siteBaseUrl()}/start`)}>
          通知を使えません。
        </OpenInBrowser>
      ) : (
        <DeviceSetup {...push} onHome={await isSetupLeft(push)} />
      )}
      <p>
        サイトに出る名前: {displayName(user)}　<Link href="/profile" className="no-break">
          名前・楽器・アイコンを入れる »
        </Link>
        <br />
        <span className="meta">活動報告では、ログインしていない人にも見えます。</span>
      </p>

      <h2 className="section-title">このサイトですること</h2>
      <ul className="line-list">
        <li>
          <Link href="/activity-schedules" className="row-link">練習の出欠を答える</Link>
        </li>
        <li>
          <Link href="/events" className="row-link">ライブの出欠を答えて、演奏する曲を見る</Link>
        </li>
        <li>
          <Link href="/polls" className="row-link">日程調整に答える</Link>
        </li>
        <li>
          <Link href="/posts" className="row-link">活動報告で写真と動画を見る</Link>
        </li>
      </ul>
      <p className="button-row">
        <Link className="btn" href="/">
          ホームへ
        </Link>
        <Link href="/guide">使い方 »</Link>
      </p>
    </>
  )
}
