'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { clearChats } from '@/features/assistant/assistant.store'
import { isCurrentSection } from '../shell.logic'
import { signOutAction } from '../shell.actions'

type Props = {
  userName: string | null
  loggedIn: boolean
  /** AI の機能が使えるとき（鍵が設定されているとき）だけ、メニューに出す */
  aiEnabled: boolean
}

const MEMBER_ITEMS = [
  { href: '/', label: 'ホーム' },
  { href: '/posts', label: '活動報告' },
  { href: '/schedule', label: '予定' },
  { href: '/polls', label: '日程調整' },
  { href: '/users', label: 'メンバー' },
  { href: '/profile', label: 'マイページ' },
]
const AI_ITEM = { href: '/assistant', label: 'AIに頼む' }

const GUEST_ITEMS = [
  { href: '/', label: 'ホーム' },
  { href: '/posts', label: '活動報告' },
  { href: '/auth/signin', label: 'ログイン' },
  { href: '/auth/signup', label: '新規登録' },
]

/** 題名の下に並ぶメニュー。いまいる場所は太字にする */
export function SiteNav({ userName, loggedIn, aiEnabled }: Props) {
  const pathname = usePathname()
  const items = loggedIn ? (aiEnabled ? [...MEMBER_ITEMS, AI_ITEM] : MEMBER_ITEMS) : GUEST_ITEMS
  return (
    <nav className="site-nav" aria-label="メニュー">
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={isCurrentSection(pathname, item.href) ? 'page' : undefined}>
          {item.label}
        </Link>
      ))}
      {loggedIn && (
        <form action={signOutAction} onSubmit={clearChats} className="who">
          <span className="pc-only">{userName ?? '名前未設定'} さん ｜ </span>
          <button type="submit" className="linklike">
            ログアウト
          </button>
        </form>
      )}
    </nav>
  )
}
