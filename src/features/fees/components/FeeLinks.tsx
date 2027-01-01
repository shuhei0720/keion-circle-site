import Link from 'next/link'
import { formatWallClock } from '@/lib/wallclock'
import type { FeeSheetSummary } from '../fees.types'

/** 集金の表の一覧。detail は、題名のうしろに出す金額 */
export function FeeLinks({ sheets, detail }: { sheets: FeeSheetSummary[]; detail: (sheet: FeeSheetSummary) => string }) {
  return (
    <ul className="line-list">
      {sheets.map((sheet) => (
        <li key={sheet.id}>
          <Link href={`/fees/${sheet.id}`} className="row-link">
            {sheet.title}
          </Link>
          <span className="meta">
            　{detail(sheet)}
            {sheet.deadline && `・期限 ${formatWallClock(sheet.deadline, 'shortDate')}`}
          </span>
        </li>
      ))}
    </ul>
  )
}
