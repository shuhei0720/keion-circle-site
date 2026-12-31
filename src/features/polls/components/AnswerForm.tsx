'use client'

import { useState } from 'react'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { formatPeriod } from '@/lib/wallclock'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { STATUS_LABEL, STATUS_MARK } from '@/features/schedule/schedule.logic'
import { ATTENDANCE_STATUSES } from '@/features/schedule/schedule.types'
import type { AnswerValue, PollOptionRef } from '../polls.types'

type Props = {
  action: FormAction
  options: PollOptionRef[]
  /** ログインしている本人が答えるときの名前。登録していない人の分を入れるときは null（名前の欄を出す） */
  memberName: string | null
  /** いまの回答。まだ答えていなければ null（全部 × から始める） */
  current: { name?: string; answers: Record<string, AnswerValue>; comment: string | null } | null
  /** 保存したときの知らせ。null なら出さない（回答を取り消したあとに、残さない） */
  savedNote: string | null
  /** 直そうとした回答が、もう無い（ほかで消された）。そのことを出す。保存できたら出さない（「保存しました」と並べない） */
  gone: boolean
}

/** 名前と、候補ごとの ○ △ × を入れて回答するフォーム */
export function AnswerForm({ action, options, memberName, current, savedNote, gone }: Props) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)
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
      {gone && !state.saved && !state.error && <p className="note">直そうとした回答は、削除されています。新しく入力してください。</p>}
      {state.saved && savedNote && (
        <p className="note" role="status">
          {savedNote}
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
