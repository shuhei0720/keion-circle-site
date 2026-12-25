import Link from 'next/link'
import { formatWallClock } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
import { STATUS_LABEL, STATUS_MARK } from '@/features/schedule/schedule.logic'
import { ATTENDANCE_STATUSES } from '@/features/schedule/schedule.types'
import type { OptionTally, PollDetail } from '../polls.types'

type Props = {
  poll: PollDetail
  tallies: OptionTally[]
  /** 「この日に決める」を出すか（受付中で、作った人か管理者のとき） */
  canDecide: boolean
}

/** 候補ごとの集計と、だれがどう答えたかの表 */
export function PollResults({ poll, tallies, canDecide }: Props) {
  return (
    <>
      <div className="table-scroll">
        <table className="grid-table">
          <thead>
            <tr>
              <th scope="col">候補の日時</th>
              {ATTENDANCE_STATUSES.map((value) => (
                <th key={value} scope="col" title={STATUS_LABEL[value]}>
                  {STATUS_MARK[value]}
                </th>
              ))}
              {canDecide && <th scope="col">確定</th>}
            </tr>
          </thead>
          <tbody>
            {tallies.map(({ option, counts, best }) => {
              const decided = poll.decidedOptionId === option.id
              return (
                <tr key={option.id} className={decided || (best && poll.status === 'open') ? 'cell-best' : undefined}>
                  <th scope="row" style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                    {formatWallClock(option.startsAt, 'short')}
                    {decided && <div>↑ 決定</div>}
                    {!decided && best && poll.status === 'open' && (
                      <div className="meta" style={{ fontWeight: 'normal' }}>
                        ↑ いちばん集まれる
                      </div>
                    )}
                  </th>
                  {ATTENDANCE_STATUSES.map((value) => (
                    <td key={value} style={{ textAlign: 'center' }}>
                      {counts[value]}
                    </td>
                  ))}
                  {canDecide && (
                    <td style={{ textAlign: 'center' }}>
                      <Link href={`/polls/${poll.id}/decide?option=${option.id}`} aria-label={`${formatWallClock(option.startsAt, 'short')} に決める`} style={{ whiteSpace: 'nowrap' }}>
                        決める
                      </Link>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {poll.responses.length > 0 && (
        <>
          <h3 className="meta" style={{ marginTop: 16, fontWeight: 'bold' }}>
            ひとりずつの回答（{poll.responses.length}名）
          </h3>
          <div className="table-scroll">
            <table className="grid-table">
              <thead>
                <tr>
                  <th scope="col">名前</th>
                  {poll.options.map((option) => (
                    <th key={option.id} scope="col" style={{ whiteSpace: 'nowrap', fontWeight: 'normal', fontSize: 12 }}>
                      {formatWallClock(option.startsAt, 'shortDate')}
                      <br />
                      {formatWallClock(option.startsAt, 'time')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {poll.responses.map((response) => (
                  <tr key={response.user.id}>
                    <th scope="row" style={{ textAlign: 'left', whiteSpace: 'nowrap', fontWeight: 'normal' }}>
                      <Link href={`/users/${response.user.id}`}>{displayName(response.user)}</Link>
                    </th>
                    {poll.options.map((option) => {
                      const value = response.answers[option.id]
                      return (
                        <td key={option.id} className={value ? `cell-${value}` : undefined} style={{ textAlign: 'center' }}>
                          {value ? <span title={STATUS_LABEL[value]}>{STATUS_MARK[value]}</span> : <span className="meta">-</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* ひとことは、表の列にすると狭い画面で読めなくなるので、表の下に並べる */}
          {poll.responses.some((response) => response.comment) && (
            <ul className="line-list" aria-label="ひとこと" style={{ marginTop: 8 }}>
              {poll.responses
                .filter((response) => response.comment)
                .map((response) => (
                  <li key={response.user.id}>
                    <span className="meta">{displayName(response.user)}:</span> {response.comment}
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}
