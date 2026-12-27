import Link from 'next/link'
import { formatWallClock } from '@/lib/wallclock'
import type { ScheduleSummary } from '../schedule.types'

type Props = {
  label: string
  items: ScheduleSummary[]
  hrefOf: (item: ScheduleSummary) => string
}

/** 予定を選んで始めるリンクの並び（報告を書く・集金の表を作る） */
export function ScheduleChoices({ label, items, hrefOf }: Props) {
  if (items.length === 0) return null
  return (
    <nav className="past-choices" aria-label={label}>
      <span className="meta">{label}: </span>
      {items.map((item) => (
        <Link key={`${item.kind}:${item.id}`} className="btn btn-small" href={hrefOf(item)}>
          {item.date && `${formatWallClock(item.date, 'shortDate')} `}
          {item.title}
        </Link>
      ))}
    </nav>
  )
}
