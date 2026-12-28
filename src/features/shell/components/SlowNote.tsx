'use client'

import { useSyncExternalStore } from 'react'

const noChange = () => () => {}

/**
 * 画面を動かすプログラムが届いていないときの知らせ。届いたら消える。
 * 届いていないので、出すのも（CSS の .slow-note）読み込み直すのも（ただのリンク）、プログラムを使わずにやる
 */
export function SlowNote() {
  const ready = useSyncExternalStore(noChange, () => true, () => false)
  if (ready) return null
  return (
    <div className="slow-note">
      <p>
        読み込みが終わっていないので、押しても動かないボタンがあります。
        {/* 空の href は、いまの URL を ? のうしろも含めて開き直す */}
        <a href="">読み込み直す</a>
      </p>
    </div>
  )
}
