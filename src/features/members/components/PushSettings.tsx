'use client'

import { useEffect, useState, useTransition } from 'react'
import type { FormState } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { lostResponseMessage } from '@/components/keepPageOnFailure'
import { readPushStatus, subscribePush, unsubscribePush, type PushStatus } from '../push-device'

type Props = {
  publicKey: string
  /** 本人が通知を入れている端末 */
  endpoints: string[]
  addAction: (device: unknown) => Promise<FormState>
  stopAction: (endpoint: string) => Promise<FormState>
}

const FAILED = '通知をオンにできませんでした。通信状態を確認してやり直してください。'

/** スマホの通知を、この端末で受け取る・止める */
export function PushSettings({ publicKey, endpoints, addAction, stopAction }: Props) {
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [sending, startTransition] = useTransition()
  const pending = asking || sending

  useEffect(() => {
    readPushStatus(endpoints, publicKey).then(setStatus, () => setStatus('unsupported'))
  }, [endpoints, publicKey])

  const askAndTurnOn = async () => {
    setError(null)
    setAsking(true)
    // iPhone では、押した直後でないと許可を聞けない。ほかの処理を先に挟まない。
    // 答えと送り先を待つ間は startTransition に入れない（入れると、待っている間、ほかのページへも移れなくなる）
    const permission = await Notification.requestPermission().catch(() => 'default')
    const device = permission === 'granted' ? await subscribePush(publicKey).catch(() => null) : null
    setAsking(false)
    if (permission === 'denied') return setStatus('denied')
    if (permission !== 'granted') return setError('通知が許可されていません。もう一度押して、許可してください。')
    if (!device) return setError(FAILED)
    startTransition(() => register(device))
  }

  const register = async (device: PushSubscription) => {
    try {
      const { error: refused } = await addAction(device.toJSON())
      if (!refused) return setStatus('on')
      setError(refused)
    } catch (err) {
      setError(lostResponseMessage(err, FAILED))
    }
    // サーバーが覚えていない送り先を残さない
    await unsubscribePush().catch(() => null)
  }

  const turnOff = async () => {
    setError(null)
    try {
      const stopped = await unsubscribePush()
      setStatus('off')
      // 端末では止まっている。サーバーに残っても、次に送ったときに消える
      if (stopped) await stopAction(stopped.endpoint)
    } catch (err) {
      setError(lostResponseMessage(err, '通信が切れました。ページを読み込み直して、止まっているか確かめてください。'))
    }
  }

  return (
    <section id="push">
      <h2 className="section-title">スマホの通知</h2>
      <p>お知らせメールと同じ内容が、通知で届きます。</p>
      <FormError message={error} />
      {status === 'off' && (
        <p className="button-row">
          <button type="button" className="btn" disabled={pending} onClick={askAndTurnOn}>
            {pending ? '設定中…' : 'この端末で受け取る'}
          </button>
        </p>
      )}
      {status === 'on' && (
        <>
          <p role="status">この端末: オン</p>
          <p className="button-row">
            <button type="button" className="btn" disabled={pending} onClick={() => startTransition(turnOff)}>
              {pending ? '設定中…' : 'この端末で止める'}
            </button>
          </p>
        </>
      )}
      {status === 'denied' && <p>この端末では、通知が止められています。端末の設定で、このサイトの通知を許可してください。そのあと、ページを読み込み直してください。</p>}
      {status === 'unsupported' && <p>この画面では使えません。LINE などのアプリの中なら、ふだんのブラウザで開いてください。iPhone は iOS 16.4 から使えます。</p>}
      {status === 'home-screen' && <HomeScreenSteps />}
      <p className="meta" style={{ marginTop: 8 }}>オン・オフは端末ごとです。ログアウトした端末には届きません。メールを止めるときは、上の「お知らせメール」を外してください。</p>
    </section>
  )
}

function HomeScreenSteps() {
  return (
    <>
      <p>iPhone では、サイトをホーム画面に追加すると使えます（iOS 16.4 から）。</p>
      <ol className="step-list">
        <li>Safari の共有ボタンから「ホーム画面に追加」を選ぶ</li>
        <li>ホーム画面にできた「BOLD軽音」を開いて、ログインする</li>
        <li>マイページの「スマホの通知」で「この端末で受け取る」を押す</li>
      </ol>
    </>
  )
}
