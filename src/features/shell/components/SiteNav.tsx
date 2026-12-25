'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { isCurrentSection } from '../shell.logic'
import { signOutAction } from '../shell.actions'

type Props = {
  userName: string | null
  loggedIn: boolean
}

const MEMBER_ITEMS = [
  { href: '/', label: 'ホーム' },
  { href: '/posts', label: '活動報告' },
  { href: '/schedule', label: '予定' },
  { href: '/polls', label: '日程調整' },
  { href: '/users', label: 'メンバー' },
  { href: '/profile', label: 'マイページ' },
]

const GUEST_ITEMS = [
  { href: '/', label: 'ホーム' },
  { href: '/posts', label: '活動報告' },
  { href: '/auth/signin', label: 'ログイン' },
  { href: '/auth/signup', label: '新規登録' },
]

/** 題名の下に並ぶメニュー。いまいる場所は太字にする */
export function SiteNav({ userName, loggedIn }: Props) {
  const pathname = usePathname()
  const items = loggedIn ? MEMBER_ITEMS : GUEST_ITEMS
  return (
    <nav className="site-nav" aria-label="メニュー">
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={isCurrentSection(pathname, item.href) ? 'page' : undefined}>
          {item.label}
        </Link>
      ))}
      {loggedIn && (
        <form action={signOutAction} className="who">
          {userName ?? '名前未設定'} さん ｜{' '}
          <button type="submit" className="linklike">
            ログアウト
          </button>
        </form>
      )}
    </nav>
  )
}
