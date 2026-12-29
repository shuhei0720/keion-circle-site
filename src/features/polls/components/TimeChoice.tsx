import { rangeLabel, type TimeRange } from '../candidates.logic'
import { OTHER, addTyped, changeTyped, chooseLength, lengthLabel, removeTyped, startChoices, toggleStart, typedProblem, typedRange, type TimePick } from '../time-choice.logic'
import { TimeRangeFields } from './TimeRangeFields'

type Props = {
  pick: TimePick
  onPick: (pick: TimePick) => void
  /** 長さのボタンに出すもの（分） */
  lengths: number[]
  /** いまの候補と最近の候補の時間。ボタンの区切りを合わせる */
  used: TimeRange[]
}

type ChoiceProps = { type: 'radio' | 'checkbox'; name: string; value: string; label: string; checked: boolean; onChange: () => void }

/** 押すボタン。中身はラジオかチェックなので、画面の準備が終わる前に押しても選べる */
function Choice({ type, name, value, label, checked, onChange }: ChoiceProps) {
  return (
    <span className="opt">
      {/* autoComplete="off" が無いと、「戻る」で開いたとき、ブラウザが前に選んでいたものを入れ直す。入力の続きには、CandidatePicker がまとめて入れる */}
      <input type={type} id={`${name}-${value}`} name={name} autoComplete="off" data-keep="off" value={value} checked={checked} onChange={onChange} />
      <label htmlFor={`${name}-${value}`}>{label}</label>
    </span>
  )
}

/** これから押す日に付ける時間を選ぶ。何時間やるかを決めると、その長さの「何時から何時」がボタンに出る。時間はいくつでも選べる */
export function TimeChoice({ pick, onPick, lengths, used }: Props) {
  const isOther = pick.length === OTHER
  const options = [...lengths.map((minutes) => ({ value: String(minutes), label: lengthLabel(minutes) })), { value: OTHER, label: 'ほか' }]
  const add = (
    <button type="button" className="btn time-add" onClick={() => onPick(addTyped(pick, used))}>
      ＋ ほかの時間
    </button>
  )
  return (
    <>
      <p className="candidates-step">
        <span aria-hidden="true">1</span>何時間やる？
      </p>
      <div className="choice time-choices" role="radiogroup" aria-label="長さ">
        {options.map(({ value, label }) => (
          <Choice key={value} type="radio" name="timeLength" value={value} label={label} checked={pick.length === value} onChange={() => onPick(chooseLength(pick, value, used))} />
        ))}
      </div>

      <p className="candidates-step">
        <span aria-hidden="true">2</span>何時から？<small>いくつでも選べます</small>
      </p>
      {!isOther && (
        <div className="choice time-choices is-ranges" role="group" aria-label="時間">
          {startChoices(pick.length, used).map((range) => (
            <Choice key={range.start} type="checkbox" name="timeStart" value={range.start} label={rangeLabel(range)} checked={pick.starts.includes(range.start)} onChange={() => onPick(toggleStart(pick, range.start))} />
          ))}
          {add}
        </div>
      )}
      {pick.typed.map((row, i) => {
        const label = `${i + 1}つ目の時間`
        const range = typedRange(pick, row)
        const problem = typedProblem(pick, row)
        const remove = (
          <button type="button" className="btn btn-small" onClick={() => onPick(removeTyped(pick, row.key))} aria-label={`${label}を外す`}>
            外す
          </button>
        )
        return isOther ? (
          <TimeRangeFields key={row.key} label={label} range={range} onChange={(next) => onPick(changeTyped(pick, row.key, next))} problem={problem}>
            {remove}
          </TimeRangeFields>
        ) : (
          <span key={row.key} className="time-range">
            <input type="time" autoComplete="off" required value={row.start} onChange={(event) => onPick(changeTyped(pick, row.key, { ...row, start: event.target.value }))} aria-label={`${label}の始まり`} />
            <strong aria-live="polite">{problem ?? rangeLabel(range)}</strong>
            {remove}
          </span>
        )
      })}
      {isOther && (
        <div className="time-more">
          {add}
          <span className="meta">終わりは空けてもよい</span>
        </div>
      )}
    </>
  )
}
