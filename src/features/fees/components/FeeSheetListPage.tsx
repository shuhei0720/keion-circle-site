// 集金の一覧（残っている表・人ごとの残り・済んだ表）。
import Link from 'next/link'
import { isAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { formatWallClock } from '@/lib/wallclock'
import { DIRECTION_LABEL, UNSETTLED_LABEL, feeBalances, feeTotals, formatYen, isOverdue, ownUnsettled } from '../fees.logic'
import { listFeeSheets } from '../fees.service'
import type { FeeSheetSummary } from '../fees.types'

function FeeSheetRow({ sheet, viewerId, now }: { sheet: FeeSheetSummary; viewerId: string; now: Date }) {
  const totals = feeTotals(sheet.entries)
  const own = ownUnsettled(sheet, viewerId)
  return (
    <li>
      <p>
        <span className="tag">{DIRECTION_LABEL[sheet.direction]}</span>
        {own && (
          <span className="tag soon">
            自分は{UNSETTLED_LABEL[sheet.direction]} {formatYen(own.amount)}
          </span>
        )}
      </p>
      <p className="row-title">
        <Link href={`/fees/${sheet.id}`} className="row-link">
          {sheet.title}
        </Link>
      </p>
      <div className="meta facts">
        <span>
          {sheet.entries.length}名・{formatYen(totals.total)}
        </span>
        <span>{totals.restCount === 0 ? '全員済み' : `残り ${totals.restCount}名・${formatYen(totals.rest)}`}</span>
        {sheet.deadline && totals.restCount > 0 && (
          <span>
            期限 {formatWallClock(sheet.deadline, 'shortDate')}
            {isOverdue(sheet, now) && '（過ぎています）'}
          </span>
        )}
      </div>
    </li>
  )
}

function FeeSheetRows({ sheets, viewerId, now }: { sheets: FeeSheetSummary[]; viewerId: string; now: Date }) {
  return (
    <ul className="line-list">
      {sheets.map((sheet) => (
        <FeeSheetRow key={sheet.id} sheet={sheet} viewerId={viewerId} now={now} />
      ))}
    </ul>
  )
}

export async function FeeSheetListPage() {
  const user = await requireUser('/fees')
  const sheets = await listFeeSheets(user)
  const open = sheets.filter((sheet) => feeTotals(sheet.entries).restCount > 0)
  const done = sheets.filter((sheet) => !open.includes(sheet))
  const balances = feeBalances(open)
  const now = new Date()
  return (
    <>
      <h1 className="page-title">集金</h1>
      <p>だれがいくら払ったかの表です。補助などをメンバーへ渡すときにも使います。支払いそのものは、現金などで直接します。</p>
      {isAdminRole(user.role) && (
        <p className="button-row page-actions">
          <Link href="/fees/new" className="btn btn-primary">
            集金の表を作る
          </Link>
        </p>
      )}

      <h2 className="section-title">残っている表</h2>
      {open.length === 0 ? <p>なし</p> : <FeeSheetRows sheets={open} viewerId={user.id} now={now} />}

      {balances.length > 0 && (
        <>
          <h2 className="section-title">人ごとの残り</h2>
          <div className="table-scroll">
            <table className="grid-table fee-table">
              <thead>
                <tr>
                  <th scope="col">名前</th>
                  <th scope="col">払う</th>
                  <th scope="col">受け取る</th>
                </tr>
              </thead>
              <tbody>
                {balances.map(({ key, name, toPay, toReceive }) => (
                  <tr key={key}>
                    <th scope="row">{name}</th>
                    <td className="fee-number">{toPay > 0 && formatYen(toPay)}</td>
                    <td className="fee-number">{toReceive > 0 && formatYen(toReceive)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {done.length > 0 && (
        <>
          <h2 className="section-title">済んだ表</h2>
          <FeeSheetRows sheets={done} viewerId={user.id} now={now} />
        </>
      )}
    </>
  )
}
