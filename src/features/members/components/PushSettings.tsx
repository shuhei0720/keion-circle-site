'use client'

import { FormError } from '@/components/FormError'
import type { PushSetup } from '../members.types'
import { InstallButton } from './InstallButton'
import { PUSH_ON_PROFILE, PushHelp } from './PushHelp'
import { usePushDevice } from './usePushDevice'

/** スマホの通知を、この端末で受け取る・止める */
export function PushSettings(setup: PushSetup) {
  const { status, error, pending, turnOn, turnOff } = usePushDevice(setup)
  return (
    <section id="push">
      <h2 className="section-title">スマホの通知</h2>
      <p>お知らせメールと同じ内容が、通知で届きます。</p>
      <FormError message={error} />
      {status === 'off' && (
        <p className="button-row">
          <button type="button" className="btn" disabled={pending} onClick={() => turnOn()}>
            {pending ? '設定中…' : 'この端末で受け取る'}
          </button>
        </p>
      )}
      {status === 'on' && (
        <>
          <p role="status">この端末: オン</p>
          <p className="button-row">
            <button type="button" className="btn" disabled={pending} onClick={turnOff}>
              {pending ? '設定中…' : 'この端末で止める'}
            </button>
          </p>
        </>
      )}
      <PushHelp status={status} last={PUSH_ON_PROFILE} />
      <InstallButton />
      <p className="meta" style={{ marginTop: 8 }}>オン・オフは端末ごとです。ログアウトした端末には届きません。メールを止めるときは、上の「お知らせメール」を外してください。</p>
    </section>
  )
}
