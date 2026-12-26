import Link from 'next/link'
import { WEEKDAYS } from '@/lib/wallclock'
import { buildCalendarWeeks, shiftMonth } from '../shell.logic'

type Props = {
  /** `2027-01` 形式 */
  month: string
  /** 予定のある日（`2027-01-11` → 行き先） */
  links: Map<string, string>
  /** 今日（`2027-01-11` 形式） */
  today: string
}

/** サイドバーの月間カレンダー。予定のある日はリンクになる */
export function CalendarBox({ month, links, today }: Props) {
  const [year, m] = month.split('-').map(Number)
  return (
    <table className="calendar">
      <caption>
        <Link href={`/schedule?month=${shiftMonth(month, -1)}`} aria-label="前の月">
          «
        </Link>{' '}
        {year}年{m}月{' '}
        <Link href={`/schedule?month=${shiftMonth(month, 1)}`} aria-label="次の月">
          »
        </Link>
      </caption>
      <thead>
        <tr>
          {WEEKDAYS.map((w, i) => (
            <th key={w} scope="col" className={i === 0 ? 'sun' : i === 6 ? 'sat' : undefined}>
              {w}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {buildCalendarWeeks(month).map((week, wi) => (
          <tr key={wi}>
            {week.map((cell, di) => {
              if (!cell) return <td key={di} />
              const href = links.get(cell.key)
              const className = [cell.key === today ? 'today' : '', di === 0 ? 'sun' : di === 6 ? 'sat' : ''].filter(Boolean).join(' ')
              return (
                <td key={di} className={className || undefined} aria-current={cell.key === today ? 'date' : undefined}>
                  {href ? <Link href={href}>{cell.day}</Link> : <span>{cell.day}</span>}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
