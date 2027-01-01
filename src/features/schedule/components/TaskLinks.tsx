import Link from 'next/link'
import { formatWallClock } from '@/lib/wallclock'
import { schedulePath } from '../schedule.logic'
import type { OpenTask } from '../tasks.types'

type Props = {
  /** key は並びの中で重ならない値、label はリンクの文字、detail は日付のうしろに出すもの */
  items: { key: string; schedule: OpenTask['schedule']; label: string; detail: string }[]
}

/** ホームに出す、準備のある予定へのリンクの一覧 */
export function TaskLinks({ items }: Props) {
  return (
    <ul className="line-list">
      {items.map(({ key, schedule, label, detail }) => (
        <li key={key}>
          <Link href={`${schedulePath(schedule.kind, schedule.id)}#tasks`} className="row-link">
            {label}
          </Link>
          <span className="meta">
            　{schedule.date ? formatWallClock(schedule.date, 'shortDate') : '日時未定'}・{detail}
          </span>
        </li>
      ))}
    </ul>
  )
}
