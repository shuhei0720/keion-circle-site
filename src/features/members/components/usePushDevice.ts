'use client'

import { useEffect, useState, useTransition } from 'react'
import { lostResponseMessage } from '@/components/keepPageOnFailure'
import type { PushSetup } from '../members.types'
import { addPushDeviceAction, stopPushDeviceAction } from '../push.actions'
import { readPushStatus, subscribePush, unsubscribePush, type PushStatus } from '../push-device'

const FAILED = '通知をオンにできませんでした。通信状態を確認してやり直してください。'

/** この端末の通知の状態と、オン・オフ。status は、確かめ終わるまで null */
export function usePushDevice({ publicKey, endpoints }: PushSetup) {
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [sending, startTransition] = useTransition()

  useEffect(() => {
    readPushStatus(endpoints, publicKey).then(setStatus, () => setStatus('unsupported'))
  }, [endpoints, publicKey])

  /** @param onAllowed 通知が許可された直後に行うこと。ボタンを押した勢いが要るもの（追加の確認など）に使う */
  const turnOn = async (onAllowed?: () => void) => {
    setError(null)
    setAsking(true)
    // iPhone では、押した直後でないと許可を聞けない。ほかの処理を先に挟まない。
    // 答えと送り先を待つ間は startTransition に入れない（入れると、待っている間、ほかのページへも移れなくなる）
    const permission = await Notification.requestPermission().catch(() => 'default')
    if (permission === 'granted') onAllowed?.()
    const device = permission === 'granted' ? await subscribePush(publicKey).catch(() => null) : null
    setAsking(false)
    if (permission === 'denied') return setStatus('denied')
    if (permission !== 'granted') return setError('通知が許可されていません。もう一度押して、許可してください。')
    if (!device) return setError(FAILED)
    startTransition(() => register(device))
  }

  const register = async (device: PushSubscription) => {
    try {
      const { error: refused } = await addPushDeviceAction(device.toJSON())
      if (!refused) return setStatus('on')
      setError(refused)
    } catch (err) {
      setError(lostResponseMessage(err, FAILED))
    }
    // サーバーが覚えていない送り先を残さない
    await unsubscribePush().catch(() => null)
  }

  const stop = async () => {
    setError(null)
    try {
      const stopped = await unsubscribePush()
      setStatus('off')
      // 端末では止まっている。サーバーに残っても、次に送ったときに消える
      if (stopped) await stopPushDeviceAction(stopped.endpoint)
    } catch (err) {
      setError(lostResponseMessage(err, '通信が切れました。ページを読み込み直して、止まっているか確かめてください。'))
    }
  }

  return { status, error, pending: asking || sending, turnOn, turnOff: () => startTransition(stop) }
}
