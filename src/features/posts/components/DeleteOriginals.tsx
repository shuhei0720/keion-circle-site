'use client'

import { useActionState } from 'react'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { deleteMovedOriginalsAction } from '../posts.actions'

/** YouTube へ移したあとに残っている元の動画を、サイトの保存先から消すボタン */
export function DeleteOriginals({ count }: { count: number }) {
  const [state, action] = useActionState(deleteMovedOriginalsAction, EMPTY_FORM_STATE)
  return (
    <form action={action}>
      <p>移し終えた{count}本の、元の動画がサイトに残っています。報告で YouTube の動画を再生できたら、消して構いません。</p>
      <SubmitButton
        className="linklike danger"
        pendingLabel="削除中…"
        confirm={`元の動画${count}本をサイトから消しますか？\n元に戻せません。撮ったままの画質の動画は、サイトからも YouTube からも取り出せなくなります。`}
      >
        元の動画を消す（{count}本）
      </SubmitButton>
      <FormError message={state.error} />
    </form>
  )
}
