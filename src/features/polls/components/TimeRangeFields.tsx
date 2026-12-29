import type { TimeRange } from '../candidates.logic'

type Props = {
  /** 何の時間か（読み上げと、欄の名前に使う） */
  label: string
  range: TimeRange
  onChange: (range: TimeRange) => void
  /** このままでは候補に入れられない理由 */
  problem: string | null
}

/** 「何時から何時」を入れる、2つの欄。値は、呼び出し側が隠し項目で送る */
export function TimeRangeFields({ label, range, onChange, problem }: Props) {
  return (
    <span className="time-range">
      <input type="time" autoComplete="off" required value={range.start} onChange={(event) => onChange({ ...range, start: event.target.value })} aria-label={`${label}の始まり`} />
      〜
      <input type="time" autoComplete="off" value={range.end} onChange={(event) => onChange({ ...range, end: event.target.value })} aria-label={`${label}の終わり`} />
      <span className="meta">終わりは空けてもよい</span>
      {problem && (
        <span className="time-problem" role="status">
          {problem}
        </span>
      )}
    </span>
  )
}
