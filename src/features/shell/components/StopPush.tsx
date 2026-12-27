'use client'

import { useEffect } from 'react'
import { forgetPush } from '@/features/members/push-device'

/**
 * ログインしていない画面に置く。前の人の通知を、この端末で止める。
 * ログアウトのボタンで止めると、画面の準備ができる前に押したときや、ログインの期限が切れたときに残る
 */
export function StopPush() {
  useEffect(() => {
    // 失敗しても、次に画面を開いたときにもう一度止める
    void forgetPush()
  }, [])
  return null
}
