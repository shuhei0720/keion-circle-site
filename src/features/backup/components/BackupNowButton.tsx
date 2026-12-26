'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { takeBackupAction } from '../backup.actions'

/** いまの内容を、その場で保存するボタン */
export function BackupNowButton() {
  const [state, form] = useFormAction(takeBackupAction, EMPTY_FORM_STATE)
  return (
    <form {...form}>
      <FormError message={state.error} />
      {state.saved && (
        <p className="note" role="status">
          保存しました。
        </p>
      )}
      <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
        今すぐ保存
      </SubmitButton>
    </form>
  )
}
