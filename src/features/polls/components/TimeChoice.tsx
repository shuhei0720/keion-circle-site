import { rangeLabel, rangeProblem, type TimeRange } from '../candidates.logic'
import { OTHER, chooseLength, chooseStart, lengthLabel, pickedRange, startChoices, type TimePick } from '../time-choice.logic'
import { TimeRangeFields } from './TimeRangeFields'

type Props = {
  pick: TimePick
  onPick: (pick: TimePick) => void
  /** 長さのボタンに出すもの（分） */
  lengths: number[]
  /** いまの候補と最近の候補の時間。ボタンの区切りを合わせる */
  used: TimeRange[]
}

type ButtonsProps = { name: string; label: string; value: string; options: { value: string; label: string }[]; onChoose: (value: string) => void }

/** ボタンはラジオなので、画面の準備が終わる前に押しても選べる */
function Buttons({ name, label, value, options, onChoose }: ButtonsProps) {
  return (
    <div className={`choice time-choices${name === 'timeStart' ? ' is-ranges' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <span key={option.value} className="opt">
          {/* autoComplete="off" が無いと、「戻る」で開いたとき、ブラウザが前に選んでいたものを入れ直す */}
          <input type="radio" id={`${name}-${option.value}`} name={name} autoComplete="off" value={option.value} checked={value === option.value} onChange={() => onChoose(option.value)} />
          <label htmlFor={`${name}-${option.value}`}>{option.label}</label>
        </span>
      ))}
    </div>
  )
}

/** これから押す日に付ける時間を選ぶ。何時間やるかを決めると、その長さの「何時から何時」がボタンに出る */
export function TimeChoice({ pick, onPick, lengths, used }: Props) {
  const range = pickedRange(pick)
  const problem = rangeProblem(range)
  return (
    <>
      <p className="candidates-step">
        <span aria-hidden="true">1</span>何時間やる？
      </p>
      <Buttons
        name="timeLength"
        label="長さ"
        value={pick.length}
        options={[...lengths.map((minutes) => ({ value: String(minutes), label: lengthLabel(minutes) })), { value: OTHER, label: 'ほか' }]}
        onChoose={(length) => onPick(chooseLength(pick, length, used))}
      />

      <p className="candidates-step">
        <span aria-hidden="true">2</span>何時から？
      </p>
      {pick.length === OTHER ? (
        <TimeRangeFields label="候補の時間" range={pick.other} onChange={(other) => onPick({ ...pick, other })} problem={problem} />
      ) : (
        <Buttons
          name="timeStart"
          label="時間"
          value={pick.start}
          options={[...startChoices(pick.length, used).map((choice) => ({ value: choice.start, label: rangeLabel(choice) })), { value: OTHER, label: 'ほかの時間' }]}
          onChoose={(start) => onPick(chooseStart(pick, start))}
        />
      )}
      {pick.length !== OTHER && pick.start === OTHER && (
        <span className="time-range">
          <input type="time" autoComplete="off" required value={pick.other.start} onChange={(event) => onPick({ ...pick, other: { ...pick.other, start: event.target.value } })} aria-label="候補の時間の始まり" />
          <strong aria-live="polite">{problem ?? rangeLabel(range)}</strong>
        </span>
      )}
    </>
  )
}
