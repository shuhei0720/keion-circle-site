import Link from 'next/link'
import { formatPeriod } from '@/lib/wallclock'
import { StatusMark } from '@/features/schedule/components/StatusMark'
import { STATUS_LABEL } from '@/features/schedule/schedule.logic'
import { ATTENDANCE_STATUSES } from '@/features/schedule/schedule.types'
import { commentLine, shownComment } from '../comment.logic'
import { allAnswers, groupByDay, tallyPoll } from '../polls.logic'
import type { AnswerValue, PollDetail } from '../polls.types'
import { BoardComment } from './BoardComment'
import { BoardScroll } from './BoardScroll'
import { DayLabel } from './DayLabel'

/** 表に並べる、答えた人 */
export type BoardPerson = {
  key: string
  name: string
  comment: string | null
  answers: Record<string, AnswerValue>
  /** 名前を押したときに開く、回答を直す欄。直せない人（ほかのメンバー）は null */
  editHref: string | null
}

/** 日程の表。縦に日程、横に答えた人を並べる。スマホでは名前とコメントを縦書きにして、横に送らなくても全員が見えるようにする */
export function PollBoard({ poll, people }: { poll: PollDetail; people: BoardPerson[] }) {
  const open = poll.status === 'open'
  const line = commentLine(people.map((person) => shownComment(person.comment ?? '').shown))
  return (
    <div>
      {open && people.some((person) => person.editHref) && <p className="meta">下線のある名前を押すと、回答を直せます。</p>}
      <BoardScroll>
        <table className="grid-table board-table">
          <thead>
            <tr>
              <th scope="col" colSpan={2}>
                日程
              </th>
              {ATTENDANCE_STATUSES.map((value) => (
                <th key={value} scope="col" className={`board-count ${value}`} title={STATUS_LABEL[value]}>
                  <StatusMark status={value} />
                  <span className="sr-only">{STATUS_LABEL[value]}</span>
                </th>
              ))}
              {people.map((person) => (
                <th key={person.key} scope="col" className="board-person">
                  {open && person.editHref ? <Link href={person.editHref}>{person.name}</Link> : <span>{person.name}</span>}
                </th>
              ))}
            </tr>
          </thead>
          {groupByDay(tallyPoll(poll.options, allAnswers(poll)), ({ option }) => option.startsAt).map(({ day, rows }) => (
            <tbody key={day.getTime()}>
              {rows.map(({ option, counts, best }, index) => {
                // 予定の日時を、あとで別の日時に直していたら、どの候補にも付けない（上の「…に決定」と食い違わせない）
                const decided = poll.decided?.startsAt.getTime() === option.startsAt.getTime()
                const marked = decided || (open && best)
                return (
                  <tr key={option.id} className={marked ? 'cell-best' : undefined}>
                    {index === 0 && (
                      <th scope="rowgroup" rowSpan={rows.length} className="board-day">
                        <DayLabel date={day} />
                      </th>
                    )}
                    <th scope="row" className="board-time">
                      {formatPeriod(option.startsAt, option.endsAt, 'time')}
                      {marked && <span className="board-best">{decided ? '決定' : '最多'}</span>}
                    </th>
                    {ATTENDANCE_STATUSES.map((value) => (
                      <td key={value} className={`board-count ${value}`}>
                        {counts[value]}
                      </td>
                    ))}
                    {people.map((person) => {
                      const value = person.answers[option.id]
                      return (
                        <td key={person.key} className={value ? `board-mark cell-${value}` : 'board-mark'}>
                          {value ? <StatusMark status={value} /> : <span aria-hidden="true">-</span>}
                          <span className="sr-only">{value ? STATUS_LABEL[value] : '未回答'}</span>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          ))}
          {line > 0 && (
            <tbody className="board-comments">
              <tr>
                <th scope="row" colSpan={2}>
                  コメント
                </th>
                {ATTENDANCE_STATUSES.map((value) => (
                  <td key={value} className={`board-count ${value}`} />
                ))}
                {/* key に文を足す。文だけを書き換えると、Safari は列の幅を計算し直さず、長くした文が隣の列に重なる */}
                {people.map((person) => (
                  <td key={person.key}>{person.comment && <BoardComment key={person.comment} id={`comment-${person.key}`} name={person.name} text={person.comment} line={line} />}</td>
                ))}
              </tr>
            </tbody>
          )}
        </table>
      </BoardScroll>
    </div>
  )
}
