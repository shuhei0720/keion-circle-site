'use client'

import { useSyncExternalStore } from 'react'

/** iPhone か。サーバーでは分からないので、画面が動きはじめてから決まる */
const useIsIPhone = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => /iPhone/.test(navigator.userAgent),
    () => false
  )

/** 動画を選ぶ欄に添える、iPhone だけの説明。変換はサイトに渡る前に終わるので、その間はサイトから進み具合を出せない。選ぶ前に書いておく */
export function IPhoneVideoNote() {
  return useIsIPhone() ? <p className="meta" style={{ marginTop: 8 }}>選んだあとの待ち時間は、iPhone が動画を変換している時間です。長い動画ほどかかります。</p> : null
}
