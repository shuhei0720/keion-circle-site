'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useEffectEvent } from 'react'
import { removeOldInputs, removeUnsavedInputs } from '@/lib/unsaved-input'
import { forgetPush } from '@/features/members/push-device'
import { removeUnsavedPosts } from '@/features/posts/unsaved-post'
import { removeMoveSessions } from '@/features/youtube/upload/move-session'

/**
 * ログインしていない画面に置く。前の人の通知を止め、動画の送信の続きと、入力の続き・活動報告の書きかけを、この端末から消す。
 * ログアウトのボタンだけに任せると、画面の準備ができる前に押したときや、ログインの期限が切れたときに残る
 */
export function ClearDevice() {
  const path = usePathname()
  const clearInputs = useEffectEvent(() => {
    removeOldInputs(Date.now())
    // ログアウトすると、トップへ移る。ほかの画面では、ログインし直したあとに続きから入れられるように残す
    if (path !== '/') return
    removeUnsavedPosts(Date.now())
    removeUnsavedInputs(Date.now())
  })
  // 開いたときに1度だけ。開いたままのタブで、あとからトップへ移ったときに消すと、ほかのタブでログインした人の分まで消える
  useEffect(() => {
    clearInputs()
    removeMoveSessions()
    // 失敗しても、次に画面を開いたときにもう一度止める
    void forgetPush()
  }, [])
  return null
}
