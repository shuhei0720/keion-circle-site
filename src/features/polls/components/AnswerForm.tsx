'use client'

import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { formatWallClock } from '@/lib/wallclock'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { STATUS_LABEL, STATUS_MARK } from '@/features/schedule/schedule.logic'
import { ATTENDANCE_STATUSES } from '@/features/schedule/schedule.types'
import type { AnswerValue, PollOptionRef } from '../polls.types'

type Props = {
  action: FormAction
  options: PollOptionRef[]
  /** いまの自分の回答。未回答なら空 */
  current: Record<string, AnswerValue>
  currentComment: string
  answered: boolean
}

/** 候補ごとに ○ △ × を選んで回答するフォーム */
export function AnswerForm({ action, options, current, currentComment, answered }: Props) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)

  /** 全部の候補を同じ答えにする。このあと、違う日だけを直せる */
  function chooseAll(value: AnswerValue) {
    form.ref.current?.querySelectorAll<HTMLInputElement>(`input[type="radio"][value="${value}"]`).forEach((radio) => (radio.checked = true))
  }

  return (
    <form {...form}>
      <FormError message={state.error} />
      {/* 保存したあとに取り消したら、消す */}
      {state.saved && answered && (
        <p className="note" role="status">
          回答を保存しました。
        </p>
      )}
      {options.length > 1 && (
        <p className="choose-all" role="group" aria-label="まとめて選ぶ">
          {ATTENDANCE_STATUSES.map((value) => (
            <button key={value} type="button" className="btn btn-small" onClick={() => chooseAll(value)} aria-label={`全部 ${STATUS_MARK[value]}（${STATUS_LABEL[value]}）`}>
              全部 {STATUS_MARK[value]}
            </button>
          ))}
        </p>
      )}
      <table className="grid-table">
        <thead>
          <tr>
            <th scope="col">候補</th>
            <th scope="col">回答</th>
          </tr>
        </thead>
        <tbody>
          {options.map((option) => {
            const label = formatWallClock(option.startsAt, 'short')
            return (
              <tr key={option.id}>
                {/* 幅の狭いスマホでは、日付と時刻の間で折り返す */}
                <th scope="row" style={{ whiteSpace: 'normal', wordBreak: 'keep-all' }}>
                  {label}
                </th>
                <td>
                  <span className="choice slide" role="radiogroup" aria-label={`${label} の都合`}>
                    {ATTENDANCE_STATUSES.map((value) => {
                      const id = `answer-${option.id}-${value}`
                      return (
                        <span key={value} className="opt">
                          <input type="radio" id={id} name={`answer:${option.id}`} value={value} defaultChecked={current[option.id] === value} />
                          <label htmlFor={id} className={value} title={STATUS_LABEL[value]}>
                            <span className="mark" aria-hidden="true">
                              {STATUS_MARK[value]}
                            </span>
                            <span className="sr-only">{STATUS_LABEL[value]}</span>
                          </label>
                        </span>
                      )
                    })}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="meta" style={{ margin: '4px 0 12px' }}>
        ○ 参加　△ 未定　× 不参加
      </p>
      <label htmlFor="poll-comment" className="meta">
        ひとこと（例: 20時から参加）
      </label>
      <input id="poll-comment" name="comment" type="text" maxLength={300} defaultValue={currentComment} style={{ width: '100%', maxWidth: 480 }} />
      <div className="button-row" style={{ marginTop: 8 }}>
        <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
          {answered ? '回答を更新する' : '回答する'}
        </SubmitButton>
      </div>
    </form>
  )
}
