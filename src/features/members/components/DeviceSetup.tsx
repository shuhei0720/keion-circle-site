'use client'

import { FormError } from '@/components/FormError'
import { InstallClip } from '@/features/guide/components/InstallClip'
import { installApp } from '../install-prompt'
import type { PushSetup } from '../members.types'
import { InstallButton, useInstallable } from './InstallButton'
import { PUSH_ON_PROFILE, PushHelp } from './PushHelp'
import { usePushDevice } from './usePushDevice'

/**
 * はじめの設定。1回押すと、この端末でできること（通知と、Android ではホーム画面への追加）を続けて行う
 * @param onHome ホームの上にも「設定する」が出ているか
 */
export function DeviceSetup({ onHome, ...setup }: PushSetup & { onHome: boolean }) {
  const { status, error, pending, turnOn } = usePushDevice(setup)
  const installable = useInstallable()
  return (
    <section id="setup" className="device-setup">
      <FormError message={error} />
      {status === null && <p>確認中…</p>}
      {status === 'off' && (
        <>
          <p>新しい予定や日程調整が、この端末に通知で届くようにします。{installable && 'ホーム画面への追加も続けて出ます。'}</p>
          <p className="button-row">
            <button type="button" className="btn btn-primary" disabled={pending} onClick={() => turnOn(installApp)}>
              {pending ? '設定中…' : '設定する'}
            </button>
          </p>
        </>
      )}
      {status === 'on' && (
        <p className="note" role="status">
          設定が終わりました。
        </p>
      )}
      <PushHelp status={status} last={onHome ? 'ホームの上に出る「設定する」を押す' : PUSH_ON_PROFILE} />
      {status === 'home-screen' && <InstallClip />}
      {status !== null && status !== 'off' && <InstallButton />}
    </section>
  )
}
