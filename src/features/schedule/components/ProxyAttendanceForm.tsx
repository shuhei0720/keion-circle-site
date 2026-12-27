'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { STATUS_MARK, attendanceLabel } from '../schedule.logic'
import { ATTENDANCE_STATUSES, type AttendanceStatus, type ProxyAttendanceState } from '../schedule.types'

type Props = {
  /** 予定の種類と ID を bind 済みの Server Action */
  action: (prev: ProxyAttendanceState, formData: FormData) => Promise<ProxyAttendanceState>
  /** 選べる人と、いまの答え（未回答は null） */
  members: { user: PersonRef; status: AttendanceStatus | null }[]
}

/** 管理者が、ほかの人の出欠をまとめて代わりに入れるフォーム */
export function ProxyAttendanceForm({ action, members }: Props) {
  const [state, form] = useFormAction<ProxyAttendanceState>(action, { error: null })
  return (
    // 画面の準備が終わる前に押すと、ページが作り直される。そのときも結果が見えるように、開いておく
    <details className="fold proxy-attendance" open={Boolean(state.error || state.message)}>
      <summary>ほかの人の出欠を入れる</summary>
      {/* 読み込み直したときに、ブラウザが前の選択を戻さないようにする（もとの答えと合わなくなる） */}
      <form {...form} autoComplete="off">
        <FormError message={state.error} />
        {!state.error && state.message && (
          <p className="note" role="status">
            {state.message}
          </p>
        )}
        <ul className="answer-list">
          {members.map(({ user, status: current }) => (
            // 答えが変わったら、欄を作り直して、いまの答えを選んだ状態にする
            <li key={`${user.id}:${current}`}>
              <span>{displayName(user)}</span>
              <input type="hidden" name="member" value={user.id} />
              <input type="hidden" name={`from:${user.id}`} value={current ?? 'clear'} />
              <span className="choice rounds" role="radiogroup" aria-label={`${displayName(user)} の出欠`}>
                {[...ATTENDANCE_STATUSES, null].map((status) => {
                  const value = status ?? 'clear'
                  const id = `proxy-${user.id}-${value}`
                  return (
                    <span key={value} className="opt">
                      <input type="radio" id={id} name={`to:${user.id}`} value={value} defaultChecked={status === current} />
                      <label htmlFor={id} className={value} title={attendanceLabel(status)}>
                        <span aria-hidden="true">{status ? STATUS_MARK[status] : '−'}</span>
                        <span className="sr-only">{attendanceLabel(status)}</span>
                      </label>
                    </span>
                  )
                })}
              </span>
            </li>
          ))}
        </ul>
        <p className="meta">○ 参加　△ 未定　× 不参加　− 未回答</p>
        <div className="button-row">
          <SubmitButton pendingLabel="保存中…">出欠を保存する</SubmitButton>
        </div>
      </form>
    </details>
  )
}
