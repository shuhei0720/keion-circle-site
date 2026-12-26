'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { deleteYouTubeVideoAction } from '../posts.actions'

type Props = {
  id: string
  title: string
  /** 上げてから1日たっていないか */
  recent: boolean
  /** もう YouTube に無いか（一覧から外すだけになる） */
  missing: boolean
}

/** どの報告にも付いていない動画を、YouTube から消すボタン */
export function DeleteYouTubeVideo({ id, title, recent, missing }: Props) {
  const label = missing ? '一覧から外す' : 'YouTube から消す'
  const warning = `「${title}」を YouTube から消しますか？\n元に戻せません。${recent ? '\n上げたばかりの動画です。だれかが書いている途中の報告の動画かもしれません。' : ''}`
  const [state, form] = useFormAction(deleteYouTubeVideoAction.bind(null, id, missing), EMPTY_FORM_STATE)
  return (
    <form {...form} style={{ display: 'inline' }}>
      <SubmitButton
        className="linklike danger"
        pendingLabel="削除中…"
        ariaLabel={`${title} を${missing ? '一覧から外す' : ' YouTube から消す'}`}
        confirm={missing ? undefined : warning}
      >
        {label}
      </SubmitButton>
      <FormError message={state.error} />
    </form>
  )
}
