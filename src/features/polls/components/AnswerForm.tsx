'use client'

import Link from 'next/link'
import { useEffect, useState, type MouseEvent } from 'react'
import { EMPTY_FORM_STATE, type FormState } from '@/lib/form-state'
import { formatPeriod } from '@/lib/wallclock'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { useKeepInput } from '@/components/KeepInput'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { STATUS_LABEL, STATUS_MARK } from '@/features/schedule/schedule.logic'
import { ATTENDANCE_STATUSES } from '@/features/schedule/schedule.types'
import { rememberOwnAnswer } from '../own-answer'
import type { AnswerState, AnswerValue, PollOptionRef } from '../polls.types'

type Props = {
  action: (prev: FormState, formData: FormData) => Promise<AnswerState>
  options: PollOptionRef[]
  /** ログインしている本人が答えるときの名前。登録していない人の分を入れるときは null（名前の欄を出す） */
  memberName: string | null
  /** いまの回答。まだ答えていなければ null（全部 × から始める） */
  current: { name?: string; answers: Record<string, AnswerValue>; comment: string | null } | null
  /** 保存したときの知らせ。null なら出さない（回答を取り消したあとに、残さない） */
  savedNote: string | null
  /** 直そうとした回答が、もう無い（ほかで消された）。そのことを出す。保存できたら出さない（「保存しました」と並べない） */
  gone: boolean
  /** 登録していない人の回答を直すページ（`?edit=` を付けて開く）。渡すと、保存の知らせと、同じ名前のエラーに、直す所へのリンクを付ける */
  editPath?: string
  /** 渡すと、保存した回答を、この日程調整での「自分の回答」として端末に覚える（ログインしていない人が、あとで直せるように） */
  rememberFor?: string
}

/** 名前と、候補ごとの ○ △ × を入れて回答するフォーム */
export function AnswerForm({ action, options, memberName, current, savedNote, gone, editPath, rememberFor }: Props) {
  const [state, form] = useFormAction<AnswerState>(action, EMPTY_FORM_STATE)
  const { finish } = useKeepInput()
  const savedId = state.guest?.id
  const editing = current !== null
  useEffect(() => {
    if (rememberFor && savedId) rememberOwnAnswer(rememberFor, savedId, Date.now(), { keepOther: editing })
  }, [rememberFor, savedId, editing])
  const editHref = (id: string) => `${editPath}?edit=${id}#answer`
  /** 「この回答を直す »」を押したとき。新しく入れるのをやめるので、断られた入力の続きは残さない。新しいタブで開くときは、この画面が残るので消さない */
  const leaveToEdit = (event: MouseEvent) => {
    if (!(event.metaKey || event.ctrlKey || event.shiftKey)) finish()
  }
  // 新しく答えたあとは、欄が空に戻る。だれの回答を保存したかと、直す所を出す
  const added = current === null && editPath ? state.guest : undefined
  // 画面の準備が終わる前に送ってエラーになると、開き直したページになり、選んだものは残らない。
  // 全部 × や前の回答に戻すと、気づかずに送ってしまうので、選んでいない状態で出す
  const [lost, setLost] = useState(state.error !== null)
  // 保存できたら、欄は保存した回答に戻る
  if (lost && state.saved) setLost(false)

  /** 全部の候補を同じ答えにする。このあと、違う日だけを直せる */
  function chooseAll(value: AnswerValue) {
    form.ref.current?.querySelectorAll<HTMLInputElement>(`input[type="radio"][value="${value}"]`).forEach((radio) => (radio.checked = true))
  }

  return (
    <form {...form} onKeyDown={ignoreEnter}>
      <FormError message={state.error} />
      {state.error && state.takenId && editPath && (
        <p>
          <Link href={editHref(state.takenId)} onClick={leaveToEdit}>
            この回答を直す »
          </Link>
        </p>
      )}
      {gone && !state.saved && !state.error && <p className="note">直そうとした回答は、削除されています。新しく入力してください。</p>}
      {state.saved && savedNote && (
        <p className="note" role="status">
          {added ? (
            <>
              「{added.name}」の回答を保存しました。
              <Link href={editHref(added.id)} className="no-break">
                直す
              </Link>
            </>
          ) : (
            savedNote
          )}
        </p>
      )}
      <p className="answer-field">
        {memberName === null ? (
          <>
            <label htmlFor="poll-name">名前</label>
            <input id="poll-name" name="name" type="text" required maxLength={30} autoComplete="nickname" defaultValue={current?.name ?? ''} />
          </>
        ) : (
          <>
            <strong>名前</strong> {memberName}
          </>
        )}
      </p>
      <p className="answer-field">
        <strong>日程</strong>
      </p>
      {options.length > 1 && (
        <p className="choose-all" role="group" aria-label="まとめて選ぶ">
          {ATTENDANCE_STATUSES.map((value) => (
            <button key={value} type="button" className="btn btn-small" onClick={() => chooseAll(value)} aria-label={`全部 ${STATUS_MARK[value]}（${STATUS_LABEL[value]}）`}>
              全部 {STATUS_MARK[value]}
            </button>
          ))}
        </p>
      )}
      <ul className="answer-list">
        {options.map((option) => {
          const label = formatPeriod(option.startsAt, option.endsAt, 'slash')
          const [day, time] = label.split(' ')
          const chosen = lost ? undefined : current ? current.answers[option.id] : 'no'
          return (
            <li key={option.id}>
              <span>
                <span className="no-break">{day}</span> <span className="no-break">{time}</span>
              </span>
              <span className="choice rounds" role="radiogroup" aria-label={`${label} の都合`}>
                {ATTENDANCE_STATUSES.map((value) => {
                  const id = `answer-${option.id}-${value}`
                  return (
                    <span key={value} className="opt">
                      <input type="radio" id={id} name={`answer:${option.id}`} value={value} defaultChecked={chosen === value} />
                      <label htmlFor={id} className={value} title={STATUS_LABEL[value]}>
                        <span aria-hidden="true">{STATUS_MARK[value]}</span>
                        <span className="sr-only">{STATUS_LABEL[value]}</span>
                      </label>
                    </span>
                  )
                })}
              </span>
            </li>
          )
        })}
      </ul>
      <p className="meta" style={{ margin: '4px 0 12px' }}>
        ○ 参加　△ 未定　× 不参加
      </p>
      <p className="answer-field">
        <label htmlFor="poll-comment">コメント</label>
        <input id="poll-comment" name="comment" type="text" maxLength={300} defaultValue={current?.comment ?? ''} />
      </p>
      <div className="button-row answer-send">
        <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
          {current ? '変更する' : '入力する'}
        </SubmitButton>
      </div>
    </form>
  )
}
