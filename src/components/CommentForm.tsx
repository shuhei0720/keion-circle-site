'use client'

import { useActionState } from 'react'
import { EMPTY_FORM_STATE, type FormState } from '@/lib/form-state'
import { FormError } from './FormError'
import { SubmitButton } from './SubmitButton'

/** コメントの入力欄（活動報告・予定で共通） */
export function CommentForm({ action }: { action: (prev: FormState, formData: FormData) => Promise<FormState> }) {
  const [state, formAction] = useActionState(action, EMPTY_FORM_STATE)
  return (
    <form action={formAction} style={{ marginTop: 10 }}>
      <FormError message={state.error} />
      <label htmlFor="comment-content" className="meta">
        コメントを書く
      </label>
      <textarea id="comment-content" name="content" rows={3} required maxLength={1000} />
      <div className="button-row" style={{ marginTop: 6 }}>
        <SubmitButton pendingLabel="送信中…">コメントする</SubmitButton>
      </div>
    </form>
  )
}
