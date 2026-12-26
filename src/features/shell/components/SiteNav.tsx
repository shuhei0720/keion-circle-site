'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { clearChats } from '@/features/assistant/assistant.store'
import { removeUnsavedPosts } from '@/features/posts/unsaved-post'
import { currentWaiting, noWaiting, subscribeWaiting } from '../navigation.client'
import { isCurrentSection } from '../shell.logic'
import { signOutAction } from '../shell.actions'
import { Strings } from './Strings'

type Props = {
  userName: string | null
  loggedIn: boolean
  /** AI の機能が使えるとき（鍵が設定されているとき）だけ、メニューに出す */
  aiEnabled: boolean
}

/** 使う順に並べる: 日程を決める → 予定に出欠を付ける → 終わったら報告を読む */
const MEMBER_ITEMS = [
  { href: '/', label: 'ホーム' },
  { href: '/polls', label: '日程調整' },
  { href: '/schedule', label: '予定' },
  { href: '/posts', label: '活動報告' },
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

type Mark = { x: number; y: number; width: number }

const ONE_STRING = [2]

/** ログアウトするとき、この端末に残した会話と書きかけを消す（同じ端末を使うほかの人に見せない） */
function clearDevice(): void {
  clearChats()
  removeUnsavedPosts()
}

/** 題名の下に並ぶメニュー。いまいる場所には印を付ける。印は、押した項目へすべって移る */
export function SiteNav({ userName, loggedIn, aiEnabled }: Props) {
  const pathname = usePathname()
  const items = loggedIn ? (aiEnabled ? [...MEMBER_ITEMS, AI_ITEM] : MEMBER_ITEMS) : GUEST_ITEMS
  const waiting = useSyncExternalStore(subscribeWaiting, currentWaiting, noWaiting)
  // 移動の途中は、行き先の項目に印を付ける（着くのを待たずに、押せたことが分かる）
  const target = waiting ? waiting.href.split('?')[0] : pathname
  const marked = items.find((item) => isCurrentSection(target, item.href))?.href

  const nav = useRef<HTMLElement>(null)
  const [mark, setMark] = useState<Mark | null>(null)
  useLayoutEffect(() => {
    const element = nav.current
    if (!element) return
    const measure = () => {
      const link = element.querySelector<HTMLElement>('[data-marked]')
      // 項目より少し短くする（端の項目と同じ幅にすると、端数の分だけ画面からはみ出して、横に動いてしまう）
      setMark(link && { x: link.offsetLeft + 10, y: link.offsetTop + link.offsetHeight, width: link.offsetWidth - 20 })
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(element)
    return () => resize.disconnect()
  }, [marked, items.length])

  return (
    <>
      <nav ref={nav} className="site-nav" aria-label="メニュー" data-ready={mark ? '' : undefined}>
        {items.map((item) => (
          <Link key={item.href} href={item.href} aria-current={isCurrentSection(pathname, item.href) ? 'page' : undefined} data-marked={item.href === marked ? '' : undefined}>
            {item.label}
          </Link>
        ))}
        {mark && <span className="nav-mark" aria-hidden="true" style={{ transform: `translate(${mark.x}px, ${mark.y}px)`, width: mark.width }} />}
        {loggedIn && (
          <form action={signOutAction} onSubmit={clearDevice} className="who">
            <span className="pc-only who-name">{userName ?? '名前未設定'} さん</span>
            <button type="submit" className="linklike">
              ログアウト
            </button>
          </form>
        )}
      </nav>
      <Strings className="nav-string" gauges={ONE_STRING} height={24} amount={8} />
    </>
  )
}
