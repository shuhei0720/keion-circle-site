'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { installApp } from '../install-prompt'
import { hideSetupAction } from '../members.actions'
import type { PushSetup } from '../members.types'
import { PUSH_DENIED } from './PushHelp'
import { usePushDevice } from './usePushDevice'

/** 通知をどの端末にも入れていない人へ、ホームの上に出す。この端末でオンにできるならその場で行い、できないなら手順のページへ送る */
export function SetupNote(setup: PushSetup) {
  const { status, error, pending, turnOn } = usePushDevice(setup)
  const [pressed, setPressed] = useState(false)
  // 前に断った人には、ホームを開くたびに理由を出さない。いま押して断られたときだけ出す
  const refused = pressed && status === 'denied'
  const press = () => {
    setPressed(true)
    void turnOn(installApp)
  }
  return (
    <>
      <div className="note setup-note">
        <strong>通知: 未設定</strong>
        <ActionForm action={hideSetupAction}>
          <SubmitButton className="linklike">今はしない</SubmitButton>
        </ActionForm>
        {refused ? null : status === 'off' ? (
          <button type="button" className="btn btn-small btn-primary" disabled={pending} onClick={press}>
            {pending ? '設定中…' : '設定する'}
          </button>
        ) : (
          <Link className="btn btn-small btn-primary" href="/start">
            設定する
          </Link>
        )}
      </div>
      <FormError message={refused ? PUSH_DENIED : error} />
    </>
  )
}
