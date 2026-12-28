import { formatWallClock } from '@/lib/wallclock'

const COLOR: Record<number, string> = { 0: 'sun', 6: 'sat' }

/** `1/9(土)` の形の日付。土日は、カレンダーと同じ色にする */
export function DayLabel({ date }: { date: Date }) {
  const [day, weekday] = formatWallClock(date, 'slashDate').split(/(?=\()/)
  return (
    <span className={`day-label ${COLOR[date.getUTCDay()] ?? ''}`}>
      {day}
      <small>{weekday}</small>
    </span>
  )
}
