'use client'

import { useFormStatus } from 'react-dom'
import { STATUS_LABEL, STATUS_MARK } from '../schedule.logic'
import { ATTENDANCE_STATUSES, type AttendanceStatus } from '../schedule.types'

type Props = {
  /** 押したときに呼ぶ Server Action（予定の種類と ID を bind 済みのもの） */
  action: (formData: FormData) => Promise<void>
  current: AttendanceStatus | null
  /** 何の予定への回答か（読み上げ用） */
  label: string
}

function Buttons({ current, label }: Pick<Props, 'current' | 'label'>) {
  const { pending } = useFormStatus()
  return (
    <span className="att" role="group" aria-label={`${label}の出欠`}>
      {ATTENDANCE_STATUSES.map((status) => (
        <button key={status} type="submit" name="status" value={status} disabled={pending} aria-pressed={current === status} className={current === status ? `on ${status}` : status}>
          {STATUS_MARK[status]} {STATUS_LABEL[status]}
        </button>
      ))}
    </span>
  )
}

/** 出欠の回答ボタン。押すとすぐに保存される（一覧からでも個別ページからでも答えられる） */
export function AttendanceButtons({ action, current, label }: Props) {
  return (
    <form action={action} style={{ display: 'inline' }}>
      <Buttons current={current} label={label} />
    </form>
  )
}
