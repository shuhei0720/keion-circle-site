import Link from 'next/link'
import { formatWallClock } from '@/lib/wallclock'
import { STATUS_LABEL, STATUS_MARK } from '@/features/schedule/schedule.logic'
import { ATTENDANCE_STATUSES } from '@/features/schedule/schedule.types'
import { allAnswers, tallyPoll } from '../polls.logic'
import type { AnswerValue, PollDetail } from '../polls.types'

/** 表に並べる、答えた人 */
export type BoardPerson = {
  key: string
  name: string
  comment: string | null
  answers: Record<string, AnswerValue>
  /** 名前を押したときに開く、回答を直す欄。直せない人（ほかのメンバー）は null */
  editHref: string | null
}

type Props = {
  poll: PollDetail
  people: BoardPerson[]
  /** 受付中に、表の下へ出すリンク（入力欄へ移る） */
  answerLabel: string
  answerHref: string
}

/** 日程の表。縦に日程、横に答えた人を並べる */
export function PollBoard({ poll, people, answerLabel, answerHref }: Props) {
  const open = poll.status === 'open'
  const comments = people.filter((person) => person.comment)
  return (
    <div>
      {open && people.some((person) => person.editHref) && <p className="meta">下線のある名前を押すと、回答を直せます。</p>}
      <div className="table-scroll">
        <table className="grid-table board-table">
          <thead>
            <tr>
              <th scope="col">日程</th>
              {ATTENDANCE_STATUSES.map((value) => (
                <th key={value} scope="col" className="board-count" title={STATUS_LABEL[value]}>
                  {STATUS_MARK[value]}
                </th>
              ))}
              {people.map((person) => (
                <th key={person.key} scope="col" className="board-person">
                  {open && person.editHref ? <Link href={person.editHref}>{person.name}</Link> : person.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tallyPoll(poll.options, allAnswers(poll)).map(({ option, counts, best }) => {
              const decided = poll.decidedOptionId === option.id
              const marked = decided || (open && best)
              return (
                <tr key={option.id} className={marked ? 'cell-best' : undefined}>
                  <th scope="row">
                    {formatWallClock(option.startsAt, 'slash')}
                    {marked && <span className="board-best">{decided ? '決定' : '最多'}</span>}
                  </th>
                  {ATTENDANCE_STATUSES.map((value) => (
                    <td key={value} className="board-count">
                      {counts[value]}
                    </td>
                  ))}
                  {people.map((person) => {
                    const value = person.answers[option.id]
                    return (
                      <td key={person.key} className={value ? `board-mark cell-${value}` : 'board-mark'}>
                        {value ? <span title={STATUS_LABEL[value]}>{STATUS_MARK[value]}</span> : <span className="meta">-</span>}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {/* コメントは、表の列にすると狭い画面で読めなくなるので、表の下に並べる */}
      {comments.length > 0 && (
        <ul className="line-list" aria-label="コメント" style={{ marginTop: 8 }}>
          {comments.map((person) => (
            <li key={person.key}>
              <span className="meta">{person.name}:</span> {person.comment}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <p className="board-answer">
          <Link href={answerHref} className="btn btn-primary">
            {answerLabel}
          </Link>
        </p>
      )}
    </div>
  )
}
