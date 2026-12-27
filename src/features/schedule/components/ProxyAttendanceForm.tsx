'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { STATUS_LABEL, STATUS_MARK, attendanceLabel } from '../schedule.logic'
import { ATTENDANCE_STATUSES, type AttendanceStatus, type ProxyAttendanceState } from '../schedule.types'

type Props = {
  /** 予定の種類と ID を bind 済みの Server Action */
  action: (prev: ProxyAttendanceState, formData: FormData) => Promise<ProxyAttendanceState>
  /** 選べる人と、いまの答え（未回答は null） */
  members: { user: PersonRef; status: AttendanceStatus | null }[]
}

/** 管理者が、ほかの人の出欠を代わりに入れるフォーム */
export function ProxyAttendanceForm({ action, members }: Props) {
  const [state, form] = useFormAction<ProxyAttendanceState>(action, { error: null })
  return (
    // 画面の準備が終わる前に押すと、ページが作り直される。そのときも結果が見えるように、開いておく
    <details className="fold proxy-attendance" open={Boolean(state.error || state.message)}>
      <summary>ほかの人の出欠を入れる</summary>
      <form {...form}>
        <FormError message={state.error} />
        {!state.error && state.message && (
          <p className="note" role="status">
            {state.message}
          </p>
        )}
        <p>
          <label htmlFor="proxy-member">メンバー: </label>
          <select id="proxy-member" name="userId" required defaultValue="" style={{ width: 'auto', maxWidth: '100%' }}>
            {/* disabled にすると、選んでいた人がいなくなったときに、次の人が選ばれてしまう */}
            <option value="">選んでください</option>
            {members.map(({ user, status }) => (
              <option key={user.id} value={user.id}>
                {displayName(user)}（{attendanceLabel(status)}）
              </option>
            ))}
          </select>
        </p>
        <div className="button-row">
          {ATTENDANCE_STATUSES.map((status) => (
            <SubmitButton key={status} name="status" value={status}>
              {STATUS_MARK[status]} {STATUS_LABEL[status]}
            </SubmitButton>
          ))}
          <SubmitButton name="status" value="clear" className="linklike">
            未回答に戻す
          </SubmitButton>
        </div>
      </form>
    </details>
  )
}
