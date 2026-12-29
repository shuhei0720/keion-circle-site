'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { currentWaiting, noWaiting, subscribeWaiting } from '../navigation.client'
import { isCurrentSection } from '../shell.logic'
import { Strings } from './Strings'

type Props = {
  userName: string | null
  loggedIn: boolean
  /** AI の機能が使えるとき（鍵が設定されているとき）だけ、メニューに出す */
  aiEnabled: boolean
}

const HOME_ITEM = { href: '/', label: 'ホーム' }
/** ほかの項目の用事は、どれもここから頼める。だから先頭に置く */
const AI_ITEM = { href: '/assistant', label: 'AIに頼む' }

/** 使う順に並べる: 日程を決める → 練習とライブの出欠を答える → 演奏する曲を決める → 終わったら報告を読む → お金を集める */
const MEMBER_ITEMS = [
  { href: '/polls', label: '日程調整' },
  { href: '/activity-schedules', label: '練習' },
  { href: '/events', label: 'ライブ' },
  { href: '/songs', label: '曲' },
  { href: '/posts', label: '活動報告' },
  { href: '/fees', label: '集金' },
  { href: '/users', label: 'メンバー' },
  { href: '/profile', label: 'マイページ' },
]

const GUEST_ITEMS = [
  HOME_ITEM,
  { href: '/posts', label: '活動報告' },
  { href: '/auth/signin', label: 'ログイン' },
  { href: '/auth/signup', label: '新規登録' },
]

type Mark = { x: number; y: number; width: number }

const ONE_STRING = [2]

/** 題名の下に並ぶメニュー。いまいる場所には印を付ける。印は、押した項目へすべって移る */
export function SiteNav({ userName, loggedIn, aiEnabled }: Props) {
  const pathname = usePathname()
  const items = loggedIn ? [HOME_ITEM, ...(aiEnabled ? [AI_ITEM] : []), ...MEMBER_ITEMS] : GUEST_ITEMS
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
    // 幅の広い画面では、広げても中身の幅は変わらず、左の余白だけが変わる
    resize.observe(element, { box: 'border-box' })
    // 文字だけを大きくすると、メニューの大きさは変わらずに、項目の場所と幅が変わる
    for (const link of element.querySelectorAll('a')) resize.observe(link, { box: 'border-box' })
    return () => resize.disconnect()
  }, [marked, items.length])

  return (
    <>
      <nav ref={nav} className={loggedIn ? 'site-nav' : 'site-nav site-nav-guest'} aria-label="メニュー" data-ready={mark ? '' : undefined}>
        {items.map((item) => (
          <Link key={item.href} href={item.href} aria-current={isCurrentSection(pathname, item.href) ? 'page' : undefined} data-marked={item.href === marked ? '' : undefined}>
            {item.label}
          </Link>
        ))}
        {mark && <span className="nav-mark" aria-hidden="true" style={{ transform: `translate(${mark.x}px, ${mark.y}px)`, width: mark.width }} />}
        {loggedIn && <span className="pc-only who">{userName ?? '名前未設定'} さん</span>}
      </nav>
      <Strings className="nav-string" gauges={ONE_STRING} height={24} amount={8} />
    </>
  )
}
