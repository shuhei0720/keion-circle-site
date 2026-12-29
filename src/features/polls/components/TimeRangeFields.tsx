import type { ReactNode } from 'react'
import type { TimeRange } from '../candidates.logic'

type Props = {
  /** 何の時間か（読み上げと、欄の名前に使う） */
  label: string
  range: TimeRange
  onChange: (range: TimeRange) => void
  /** このままでは候補に入れられない理由 */
  problem: string | null
  /** 欄の右に出すもの */
  children: ReactNode
}

/** 「何時から何時」を入れる、2つの欄。値は、呼び出し側が隠し項目で送る */
export function TimeRangeFields({ label, range, onChange, problem, children }: Props) {
  return (
    <span className="time-range">
      <input type="time" autoComplete="off" required value={range.start} onChange={(event) => onChange({ ...range, start: event.target.value })} aria-label={`${label}の始まり`} />
      〜
      <input type="time" autoComplete="off" value={range.end} onChange={(event) => onChange({ ...range, end: event.target.value })} aria-label={`${label}の終わり`} />
      {children}
      {problem && (
        <span className="time-problem" role="status">
          {problem}
        </span>
      )}
    </span>
  )
}
