'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { WEEKDAYS, formatWallClock, monthKey, parseWallClock } from '@/lib/wallclock'
import { shiftMonth } from '@/features/shell/shell.logic'
import {
  areChosen,
  canRestore,
  daysOfWeekday,
  hasRange,
  lostAnswers,
  rangeLabel,
  rangeProblem,
  restore,
  toCandidates,
  toggleDays,
  visibleMonths,
  usedRanges,
  type AnsweredOption,
} from '../candidates.logic'
import { MAX_OPTIONS } from '../polls.logic'
import { OTHER, chooseLength, chooseStart, firstPick, lengthChoices, pickedRange } from '../time-choice.logic'
import { CandidateList } from './CandidateList'
import { TimeChoice } from './TimeChoice'

type Props = {
  /** 最初から入れておく候補（periodValue の形） */
  defaults: string[]
  /** 最近の候補（同上。新しい順）。時間のボタンに使う */
  recent: string[]
  /** 今日（`2027-01-11` 形式） */
  today: string
  /** 予定のある日 */
  busy: Record<string, string[]>
  /** 編集のとき、いまの候補ごとの回答の数 */
  answered: AnsweredOption[]
}

const dayLabel = (day: string) => formatWallClock(parseWallClock(day)!, 'shortDate')
const weekdayClass = (index: number) => (index === 0 ? 'sun' : index === 6 ? 'sat' : undefined)

/** 候補の日時を選ぶ。何時間やるかと時間を選んでカレンダーの日を押すと、その時間で候補に入る */
export function CandidatePicker({ defaults, recent, today, busy, answered }: Props) {
  const [list, setList] = useState(() => toCandidates(defaults))
  // これから押す日に付ける時間。編集のときは、いまの候補に合わせる
  const [own] = useState(list)
  const past = usedRanges(recent)
  const used = [...own, ...past]
  const [pick, setPick] = useState(() => firstPick(own, past))
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(() => {
    const first = list.find((c) => c.day >= today)
    return first ? monthKey(parseWallClock(first.day)!) : thisMonth
  })

  const months = visibleMonths(month, today)
  const range = pickedRange(pick)
  // 時刻が足りないときは、日を押せない
  const ready = rangeProblem(range) === null
  const full = list.length >= MAX_OPTIONS
  const lost = lostAnswers(answered, list)
  const toggle = (days: string[]) => setList((current) => toggleDays(current, days, range, defaults))

  // 遅い回線では、画面の準備が終わる前に時間を選べる。React はそれを取り込まないので、最初に1度だけ読む（日を押せるようになる前に読み終える）
  const root = useRef<HTMLDivElement>(null)
  const first = useRef({ pick, used })
  useLayoutEffect(() => {
    const checked = (name: string) => root.current!.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value
    const { pick: opened, used: ranges } = first.current
    // 「ほか」で開いたときは、始まりと終わりの欄が出ている
    const typed = [...root.current!.querySelectorAll<HTMLInputElement>('.time-range input')].map((input) => input.value)
    const changed = opened.length === OTHER && (typed[0] !== opened.other.start || typed[1] !== opened.other.end)
    const shown = changed ? { ...opened, other: { start: typed[0], end: typed[1] } } : opened
    const [start, length] = [checked('timeStart') ?? shown.start, checked('timeLength') ?? shown.length]
    // 画面に出ている始まりは、はじめの長さのもの。始まりを先に入れてから、長さを変える
    const started = start === shown.start ? shown : chooseStart(shown, start)
    const next = length === shown.length ? started : chooseLength(started, length, ranges)
    if (next !== opened) setPick(next)
  }, [])

  return (
    <div className="candidates" role="group" aria-label="候補の日時" ref={root}>
      <TimeChoice pick={pick} onPick={setPick} lengths={lengthChoices(own, past)} used={used} />

      <p className="candidates-step">
        <span aria-hidden="true">3</span>日付を押す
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
            const all = areChosen(list, days, range)
            return (
              <button key={name} type="button" className={weekdayClass(i)} disabled={!ready || (full && !all)} onClick={() => toggle(days)} aria-pressed={all} aria-label={`${name}曜日をまとめて選ぶ`}>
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
                  const isIn = hasRange(list, cell.key, range)
                  // ほかの時間で入っている日。押すと、いまの時間も足される（始まりが同じなら、終わりが変わる）
                  const others = list.filter((c) => c.day === cell.key && !hasRange([c], cell.key, range)).map(rangeLabel)
                  return (
                    <button
                      key={di}
                      type="button"
                      className={['day', weekdayClass(di), cell.key === today && 'today', others.length > 0 && 'has-other'].filter(Boolean).join(' ')}
                      disabled={cell.key < today || !ready || (full && !isIn)}
                      onClick={() => toggle([cell.key])}
                      aria-pressed={isIn}
                      aria-label={`${dayLabel(cell.key)}${others.length > 0 ? `（${others.join('、')} が入っています）` : ''}${events ? `（予定: ${events.join('、')}）` : ''}`}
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
      <CandidateList list={list} onChange={setList} busy={busy} />

      {/* 編集の画面を開いたあとに届いた回答は、下の数に入らない。いつも出しておく */}
      {answered.length > 0 && <span className="hint">回答のある候補を外したり始まりの時刻を変えたりすると、その回答は消えます。</span>}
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
