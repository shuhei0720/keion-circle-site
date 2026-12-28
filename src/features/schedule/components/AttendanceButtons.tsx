'use client'

import { useOptimistic } from 'react'
import { useFormStatus } from 'react-dom'
import { keepPageOnFailure } from '@/components/keepPageOnFailure'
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
    <span className="att slide" data-chosen={current ?? undefined} role="group" aria-label={`${label}の出欠`}>
      {ATTENDANCE_STATUSES.map((status) => (
        <button key={status} type="submit" name="status" value={status} disabled={pending} aria-pressed={current === status} className={current === status ? 'on' : undefined}>
          <span className="mark">{STATUS_MARK[status]}</span> {STATUS_LABEL[status]}
        </button>
      ))}
    </span>
  )
}

/** 出欠の回答ボタン。押すとすぐに保存される。印は押した瞬間に動き、保存できなかったときは元に戻る */
export function AttendanceButtons({ action, current, label }: Props) {
  const [shown, setShown] = useOptimistic(current)
  async function answer(formData: FormData) {
    const chosen = ATTENDANCE_STATUSES.find((status) => status === formData.get('status'))
    if (chosen) setShown(chosen)
    await keepPageOnFailure(() => action(formData))
  }
  return (
    <form action={answer} style={{ display: 'inline' }}>
      <Buttons current={shown} label={label} />
    </form>
  )
}
