'use client'

import { useActionState } from 'react'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { takeBackupAction } from '../backup.actions'

/** いまの内容を、その場で保存するボタン */
export function BackupNowButton() {
  const [state, action] = useActionState(takeBackupAction, EMPTY_FORM_STATE)
  return (
    <form action={action}>
      <FormError message={state.error} />
      {state.saved && (
        <p className="note" role="status">
          保存しました。
        </p>
      )}
      <SubmitButton className="btn btn-primary" pendingLabel="保存しています…">
        いますぐ保存
      </SubmitButton>
    </form>
  )
}
