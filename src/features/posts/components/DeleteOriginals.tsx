'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'

/** YouTube へ移したあとに残っている元の動画を、サイトの保存先から消すボタン */
export function DeleteOriginals({ action, count }: { action: FormAction; count: number }) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)
  return (
    <form {...form}>
      <p>
        移し終えた{count}本の、元の動画がサイトに残っています。
        <br />
        上げてから数日は、音楽の権利で止められることがあります。元の動画があれば、報告は自動で元に戻ります。落ち着いてから消してください。
      </p>
      <SubmitButton
        className="linklike danger"
        pendingLabel="削除中…"
        confirm={{ text: `元の動画${count}本をサイトから消しますか？\n元に戻せません。撮ったままの画質の動画は、サイトからも YouTube からも取り出せなくなります。`, yes: '消す' }}
      >
        元の動画を消す（{count}本）
      </SubmitButton>
      <FormError message={state.error} />
    </form>
  )
}
