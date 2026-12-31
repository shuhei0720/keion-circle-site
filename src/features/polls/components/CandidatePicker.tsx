'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { WEEKDAYS, formatWallClock, monthKey, parseWallClock } from '@/lib/wallclock'
import { useKeptState } from '@/components/useKeptState'
import { shiftMonth } from '@/features/shell/shell.logic'
import {
  areAllChosen,
  canRestore,
  daysOfWeekday,
  hasRange,
  isFullFor,
  lostAnswers,
  parseCandidates,
  rangeLabel,
  restore,
  toCandidates,
  toggleRanges,
  visibleMonths,
  usedRanges,
  type AnsweredOption,
  type Candidate,
} from '../candidates.logic'
import { MAX_OPTIONS } from '../polls.logic'
import { chooseLength, firstPick, isReady, lengthChoices, parsePick, pickedRanges } from '../time-choice.logic'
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

/** 候補の日時を選ぶ。何時間やるかと時間（いくつでも）を選んでカレンダーの日を押すと、選んだ時間が全部候補に入る */
export function CandidatePicker({ defaults, recent, today, busy, answered }: Props) {
  const [list, setList] = useState(() => toCandidates(defaults))
  // 編集のときは、これから押す日に付ける時間の長さと区切りを、いまの候補に合わせる
  const [own] = useState(list)
  const past = usedRanges(recent)
  const used = [...own, ...past]
  const [pick, setPick] = useState(() => firstPick(own, past))
  const thisMonth = today.slice(0, 7)
  /** 開いたときに出す月。いちばん早い候補のある月 */
  const firstMonth = (from: Candidate[]) => {
    const first = from.find((c) => c.day >= today)
    return first ? monthKey(parseWallClock(first.day)!) : thisMonth
  }
  const [month, setMonth] = useState(() => firstMonth(list))

  const months = visibleMonths(month, today)
  const ranges = pickedRanges(pick)
  // 時間を選んでいないときと、時刻が足りないときは、日を押せない
  const ready = isReady(pick)
  // 選んでいる時間が、もう1日ぶんは入らない。日ごとに、時間をそろえて入れるので、上限の少し手前から足せなくなる
  const full = list.length + Math.max(1, ranges.length) > MAX_OPTIONS
  const lost = lostAnswers(answered, list)
  const toggle = (days: string[]) => setList((current) => toggleRanges(current, days, ranges, defaults))

  const kept = useKeptState('candidates', { list, pick }, (raw) => {
    const { list: rows, pick: times } = raw as { list?: unknown; pick?: unknown }
    const [candidates, chosen] = [parseCandidates(rows), parsePick(times)]
    if (!candidates || !chosen) return
    setList(candidates)
    setPick(chosen)
    setMonth(firstMonth(candidates))
  })
  // 遅い回線では、画面の準備が終わる前に時間を選べる。React はそれを取り込まないので、最初に1度だけ読む（日を押せるようになる前に読み終える）
  const root = useRef<HTMLDivElement>(null)
  const first = useRef({ pick, used })
  useLayoutEffect(() => {
    const checked = (name: string) => [...root.current!.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`)].map((input) => input.value)
    const { pick: opened, used: ranges } = first.current
    const [starts, [length = opened.length]] = [checked('timeStart'), checked('timeLength')]
    // 画面に出ている時間は、はじめの長さのもの。時間を先に入れてから、長さを変える
    const chosen = starts.length > 0 ? { ...opened, starts } : opened
    const next = length === opened.length ? chosen : chooseLength(chosen, length, ranges)
    if (next !== opened) setPick(next)
  }, [])

  return (
    <div className="candidates" role="group" aria-label="候補の日時" ref={root}>
      <input {...kept} />
      <TimeChoice pick={pick} onPick={setPick} lengths={lengthChoices(own, past)} used={used} />

      <p className="candidates-step">
        <span aria-hidden="true">3</span>日付を押す{ranges.length === 0 && <small>先に時間を選んでください</small>}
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
            const all = areAllChosen(list, days, ranges)
            return (
              <button key={name} type="button" className={weekdayClass(i)} disabled={!ready || isFullFor(list, days, ranges)} onClick={() => toggle(days)} aria-pressed={all} aria-label={`${name}曜日をまとめて選ぶ`}>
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
                  const isIn = areAllChosen(list, [cell.key], ranges)
                  // ほかの時間や、選んでいる時間の一部だけで入っている日。押すと、足りない時間が足される（足すものが無く、始まりが同じで終わりだけが違うなら、終わりが変わる）
                  const others = list.filter((c) => c.day === cell.key && !(isIn && ranges.some((range) => hasRange([c], cell.key, range)))).map(rangeLabel)
                  return (
                    <button
                      key={di}
                      type="button"
                      className={['day', weekdayClass(di), cell.key === today && 'today', others.length > 0 && 'has-other'].filter(Boolean).join(' ')}
                      disabled={cell.key < today || !ready || isFullFor(list, [cell.key], ranges)}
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
