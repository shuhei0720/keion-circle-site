import { useState } from 'react'
import { formatWallClock, parseWallClock } from '@/lib/wallclock'
import { candidateProblem, rangeLabel, setRange, type Candidate, type TimeRange } from '../candidates.logic'
import { TimeRangeFields } from './TimeRangeFields'

type Props = {
  list: Candidate[]
  onChange: (next: (current: Candidate[]) => Candidate[]) => void
  /** 予定のある日 */
  busy: Record<string, string[]>
}

/** 選んだ候補の一覧。「変更」を押した行だけ、時刻の欄を開く */
export function CandidateList({ list, onChange, busy }: Props) {
  const [editing, setEditing] = useState<number | null>(null)

  function changeRange(key: number, range: TimeRange) {
    // ほかの候補と重なって開いた行も、直している途中で閉じないようにする
    setEditing(key)
    onChange((current) => setRange(current, key, range))
  }

  return (
    <ul className="candidates-list">
      {list.map((candidate, i) => {
        const day = formatWallClock(parseWallClock(candidate.day)!, 'shortDate')
        const time = rangeLabel(candidate)
        const problem = candidateProblem(list, candidate)
        // 直さないと保存できない行は、閉じない（どこを直すのかが分からなくなる）
        const open = editing === candidate.key || problem !== null
        const repeated = list[i - 1]?.day === candidate.day
        return (
          <li key={candidate.key}>
            <input type="hidden" name="optionDays" autoComplete="off" value={candidate.day} />
            <input type="hidden" name="optionTimes" autoComplete="off" value={candidate.start} />
            <input type="hidden" name="optionEnds" autoComplete="off" value={candidate.end} />
            <span className="candidates-day">
              {day} <strong>{time}</strong>
            </span>
            <button type="button" className="btn btn-small" onClick={() => setEditing(open ? null : candidate.key)} disabled={problem !== null} aria-expanded={open} aria-label={open ? `${day} の変更を閉じる` : `${day} ${time} を変更`}>
              {open ? '閉じる' : '変更'}
            </button>
            <button type="button" className="btn btn-small" onClick={() => onChange((current) => current.filter((c) => c.key !== candidate.key))} aria-label={`${day} ${time} を外す`}>
              外す
            </button>
            {open && (
              <TimeRangeFields label={`${day} `} range={candidate} onChange={(range) => changeRange(candidate.key, range)} problem={problem}>
                <span className="meta">終わりは空けてもよい</span>
              </TimeRangeFields>
            )}
            {!repeated && busy[candidate.day] && <span className="meta">予定あり: {busy[candidate.day].join('、')}</span>}
          </li>
        )
      })}
    </ul>
  )
}
