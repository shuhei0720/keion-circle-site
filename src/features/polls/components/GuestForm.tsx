import { ActionForm } from '@/components/ActionForm'
import { SubmitButton } from '@/components/SubmitButton'
import { deleteGuestAnswerAction, saveGuestAnswerAction } from '../guests.actions'
import { blankOptions } from '../polls.logic'
import type { PollDetail, PollGuestRow } from '../polls.types'
import { AnswerForm } from './AnswerForm'

/** 登録していない人の回答を入れる・直す・消す欄。guest が null なら、新しく答える */
export function GuestForm({ poll, guest, now }: { poll: PollDetail; guest: PollGuestRow | null; now: Date }) {
  const blanks = guest ? blankOptions(poll.options, guest.answers, now).length : 0
  return (
    <>
      {blanks > 0 && <p className="note">未回答の候補が{blanks}件あります。</p>}
      <AnswerForm
        key={guest?.id ?? 'new'}
        action={saveGuestAnswerAction.bind(null, poll.shareKey, guest?.id ?? null)}
        options={poll.options}
        memberName={null}
        current={guest}
        savedNote="回答を保存しました。直すときは、表の名前を押してください。"
      />
      {guest && (
        <ActionForm action={deleteGuestAnswerAction.bind(null, poll.shareKey, guest.id)} style={{ marginTop: 6 }}>
          <SubmitButton className="linklike danger" confirm={{ text: `「${guest.name}」の回答を削除しますか？`, yes: '削除する' }}>
            この回答を削除
          </SubmitButton>
        </ActionForm>
      )}
    </>
  )
}
