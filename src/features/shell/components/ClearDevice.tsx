'use client'

import { useEffect } from 'react'
import { forgetPush } from '@/features/members/push-device'
import { removeMoveSessions } from '@/features/youtube/upload/move-session'

/**
 * ログインしていない画面に置く。前の人の通知を止め、動画の送信の続きを、この端末から消す。
 * ログアウトのボタンだけに任せると、画面の準備ができる前に押したときや、ログインの期限が切れたときに残る
 */
export function ClearDevice() {
  useEffect(() => {
    removeMoveSessions()
    // 失敗しても、次に画面を開いたときにもう一度止める
    void forgetPush()
  }, [])
  return null
}
