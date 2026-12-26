import { WEEKDAYS } from '@/lib/wallclock'

/**
 * 日付を大きく見せる枠（予定の一覧で使う）。
 * 文字としては「3月8日(土)」と続けて読める並びにしておく（読み上げと検索のため）
 */
export function DateTile({ date }: { date: Date | null }) {
  if (!date) return <span className="date-tile undated">日時未定</span>
  const weekday = date.getUTCDay()
  return (
    <span className="date-tile">
      <span className="month">{date.getUTCMonth() + 1}月</span>
      <span className="day">
        {date.getUTCDate()}
        <small>日</small>
      </span>
      <span className={weekday === 0 ? 'week sun' : weekday === 6 ? 'week sat' : 'week'}>({WEEKDAYS[weekday]})</span>
    </span>
  )
}
