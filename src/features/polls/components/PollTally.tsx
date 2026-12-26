'use client'

import Link from 'next/link'
import { Fragment, useState } from 'react'
import { STATUS_LABEL, STATUS_MARK } from '@/features/schedule/schedule.logic'
import { ATTENDANCE_STATUSES, type AttendanceStatus } from '@/features/schedule/schedule.types'

export type TallyRow = {
  optionId: string
  /** `1/16(土) 19:00` 形式 */
  label: string
  /** どう答えたかごとの名前 */
  names: Record<AttendanceStatus, string[]>
  /** ○ がいちばん多い（受付中のときだけ） */
  best: boolean
  decided: boolean
}

type Props = {
  pollId: string
  rows: TallyRow[]
  /** 「この日に決める」を出すか（受付中で、作った人か管理者のとき） */
  canDecide: boolean
}

/** 候補ごとの集計。日付を押すと、だれがどう答えたかを出す */
export function PollTally({ pollId, rows, canDecide }: Props) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="table-scroll">
      <table className="grid-table">
        <thead>
          <tr>
            <th scope="col">候補</th>
            {ATTENDANCE_STATUSES.map((value) => (
              <th key={value} scope="col" title={STATUS_LABEL[value]}>
                {STATUS_MARK[value]}
              </th>
            ))}
            {canDecide && <th scope="col">確定</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ optionId, label, names, best, decided }) => {
            const answered = ATTENDANCE_STATUSES.some((value) => names[value].length > 0)
            const shown = answered && open === optionId
            return (
              <Fragment key={optionId}>
                <tr className={decided || best ? 'cell-best' : undefined}>
                  <th scope="row">
                    {answered ? (
                      <button type="button" className="tally-day" aria-expanded={shown} onClick={() => setOpen(shown ? null : optionId)}>
                        {label}
                      </button>
                    ) : (
                      label
                    )}
                    {decided && <div>↑ 決定</div>}
                    {!decided && best && (
                      <div className="meta" style={{ fontWeight: 'normal' }}>
                        ↑ 最多
                      </div>
                    )}
                  </th>
                  {ATTENDANCE_STATUSES.map((value) => (
                    <td key={value} style={{ textAlign: 'center' }}>
                      {names[value].length}
                    </td>
                  ))}
                  {canDecide && (
                    <td style={{ textAlign: 'center' }}>
                      <Link href={`/polls/${pollId}/decide?option=${optionId}`} aria-label={`${label} に決める`} style={{ whiteSpace: 'nowrap' }}>
                        決める
                      </Link>
                    </td>
                  )}
                </tr>
                {shown && (
                  <tr>
                    <td colSpan={canDecide ? 5 : 4} className="tally-names">
                      {ATTENDANCE_STATUSES.map((value) => (
                        <p key={value}>
                          <span title={STATUS_LABEL[value]}>{STATUS_MARK[value]}</span> {names[value].join('、') || 'なし'}
                        </p>
                      ))}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
