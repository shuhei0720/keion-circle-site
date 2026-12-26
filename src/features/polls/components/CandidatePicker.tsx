'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { WEEKDAYS, formatWallClock, monthKey, parseWallClock } from '@/lib/wallclock'
import { shiftMonth } from '@/features/shell/shell.logic'
import {
  DEFAULT_TIME,
  adoptTimes,
  addTime,
  alignTimes,
  canRestore,
  countUnaligned,
  daysOfWeekday,
  lostAnswers,
  restore,
  setTime,
  toCandidates,
  toggleDays,
  visibleMonths,
  type AnsweredOption,
} from '../candidates.logic'
import { MAX_OPTIONS } from '../polls.logic'

type Props = {
  /** 最初から入れておく候補（`2027-01-11T19:00` 形式） */
  defaults: string[]
  /** 今日（`2027-01-11` 形式） */
  today: string
  /** 予定のある日 */
  busy: Record<string, string[]>
  /** 編集のとき、いまの候補ごとの回答の数 */
  answered: AnsweredOption[]
}

const dayLabel = (day: string) => formatWallClock(parseWallClock(day)!, 'shortDate')
const weekdayClass = (index: number) => (index === 0 ? 'sun' : index === 6 ? 'sat' : undefined)

/** 候補の日時を選ぶ。カレンダーを押すと、上の時刻で候補に入る */
export function CandidatePicker({ defaults, today, busy, answered }: Props) {
  const [list, setList] = useState(() => toCandidates(defaults))
  // これから押す日に付ける時刻。編集のときは、いまの候補に合わせる
  const [time, setDefaultTime] = useState(() => list[0]?.time || DEFAULT_TIME)
  const [timeChanged, setTimeChanged] = useState(false)
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(() => {
    const first = list.find((c) => c.day >= today)
    return first ? monthKey(parseWallClock(first.day)!) : thisMonth
  })

  const months = visibleMonths(month, today)
  const chosen = new Set(list.map((c) => c.day))
  const full = list.length >= MAX_OPTIONS
  // 時刻を変えたときにだけ、選んだ日もそろえるかを聞く（編集の画面を開いただけで出すと、押し間違いで回答が消える）
  const unaligned = time && timeChanged ? countUnaligned(list, time) : 0
  const lost = lostAnswers(answered, list)
  const toggle = (days: string[]) => setList((current) => toggleDays(current, days, time || DEFAULT_TIME, defaults))

  // 遅い回線では、画面の準備が終わる前に時刻を直せる。React はその値を取り込まないので、最初に1度だけ読む（日を押せるようになる前に読み終える）。
  // 時刻の欄には autoComplete="off" を付ける。「戻る」で開いたとき、ブラウザが前の並びのまま時刻を入れ直し、別の日の時刻になるため
  const root = useRef<HTMLDivElement>(null)
  const firstTime = useRef(time)
  useLayoutEffect(() => {
    const [typed, ...times] = [...root.current!.querySelectorAll<HTMLInputElement>('input[type="time"]')].map((input) => input.value)
    setDefaultTime(typed)
    setTimeChanged(typed !== firstTime.current)
    setList((current) => adoptTimes(current, times))
  }, [])

  return (
    <div className="candidates" role="group" aria-label="候補の日時" ref={root}>
      <p className="candidates-time">
        <label htmlFor="candidate-time">開始時刻</label>
        <input
          id="candidate-time"
          type="time"
          autoComplete="off"
          value={time}
          onChange={(event) => {
            setDefaultTime(event.target.value)
            setTimeChanged(true)
          }}
        />
        {unaligned > 0 && (
          <button type="button" className="btn btn-small" onClick={() => setList((current) => alignTimes(current, time))}>
            選んだ日も全部 {time} にする
          </button>
        )}
      </p>

      <div className="day-picker">
        <div className="day-picker-head">
          <button type="button" className="btn btn-small" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= thisMonth} aria-label="前の月">
            ‹
          </button>
          <strong>{months.map((m) => `${Number(m.month.slice(5))}月`).join('・')}</strong>
          <button type="button" className="btn btn-small" onClick={() => setMonth(shiftMonth(months.at(-1)!.month, 1))} aria-label="次の月">
            ›
          </button>
        </div>
        <div className="day-picker-week">
          {WEEKDAYS.map((name, i) => {
            const days = daysOfWeekday(months, i, today)
            const all = days.length > 0 && days.every((day) => chosen.has(day))
            return (
              <button key={name} type="button" className={weekdayClass(i)} disabled={full && !all} onClick={() => toggle(days)} aria-pressed={all} aria-label={`${name}曜日をまとめて選ぶ`}>
                {name}
              </button>
            )
          })}
        </div>
        {months.map((m, i) => (
          <div key={m.month}>
            {i > 0 && (
              <p className="day-picker-month">
                {Number(m.month.slice(0, 4))}年{Number(m.month.slice(5))}月
              </p>
            )}
            {m.weeks.map((week, wi) => (
              <div key={wi} className="day-picker-week">
                {week.map((cell, di) => {
                  if (!cell) return <span key={di} />
                  const events = busy[cell.key]
                  return (
                    <button
                      key={di}
                      type="button"
                      className={['day', weekdayClass(di), cell.key === today && 'today'].filter(Boolean).join(' ')}
                      disabled={cell.key < today || (full && !chosen.has(cell.key))}
                      onClick={() => toggle([cell.key])}
                      aria-pressed={chosen.has(cell.key)}
                      aria-label={`${dayLabel(cell.key)}${events ? `（予定: ${events.join('、')}）` : ''}`}
                    >
                      {cell.day}
                      {events && <span className="day-mark" aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        ))}
      </div>
      <span className="hint">
        日付を押すと、上の時刻で候補に入ります。
        <br />
        「土」や「日」を押すと、その曜日がまとめて入ります。
        {months.some((m) => Object.keys(busy).some((day) => day.startsWith(m.month))) && (
          <>
            <br />
            <span className="day-mark-sample" aria-hidden="true" /> は予定のある日です。
          </>
        )}
      </span>

      <p className="candidates-count" aria-live="polite">
        <strong>候補 {list.length}件</strong>
        {full && `（${MAX_OPTIONS}件まで）`}
      </p>
      <ul className="candidates-list">
        {list.map((candidate, i) => {
          const label = dayLabel(candidate.day)
          const repeated = list[i - 1]?.day === candidate.day
          return (
            <li key={candidate.key}>
              <input type="hidden" name="optionDays" autoComplete="off" value={candidate.day} />
              <span className="candidates-day">{label}</span>
              <input
                type="time"
                autoComplete="off"
                name="optionTimes"
                required
                value={candidate.time}
                onChange={(event) => setList((current) => setTime(current, candidate.key, event.target.value))}
                aria-label={`${label} の開始時刻${repeated ? '（2つ目から）' : ''}`}
              />
              <button type="button" className="btn btn-small" onClick={() => setList((current) => addTime(current, candidate.key))} disabled={full} aria-label={`${label} に時刻を足す`}>
                ＋時刻
              </button>
              <button type="button" className="btn btn-small" onClick={() => setList((current) => current.filter((c) => c.key !== candidate.key))} aria-label={`${label} ${candidate.time} を外す`}>
                外す
              </button>
              {!repeated && busy[candidate.day] && <span className="meta">予定あり: {busy[candidate.day].join('、')}</span>}
            </li>
          )
        })}
      </ul>

      {/* 編集の画面を開いたあとに届いた回答は、下の数に入らない。いつも出しておく */}
      {answered.length > 0 && <span className="hint">回答のある候補を外したり時刻を変えたりすると、その回答は消えます。</span>}
      {lost.length > 0 && (
        <ul className="note candidates-lost">
          {lost.map((option) => {
            const label = formatWallClock(parseWallClock(option.value)!, 'short')
            return (
              <li key={option.value}>
                {label} の回答{option.count}件が消えます。
                <button type="button" className="linklike" disabled={!canRestore(list, option.value)} onClick={() => setList((current) => restore(current, option.value))} aria-label={`${label} を戻す`}>
                  戻す
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
