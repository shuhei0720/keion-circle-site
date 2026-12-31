'use client'

import { useLayoutEffect } from 'react'
import { hideMonthLinks, showMonthLinks, type MonthLinks } from '../calendar.client'

/** 「月ごとの予定」のページに置く。見ている月の、予定のある日を、サイドバーのカレンダーへ渡す（画面には何も出さない） */
export function CalendarMonthLinks({ month, links }: MonthLinks) {
  useLayoutEffect(() => {
    const mine = { month, links }
    showMonthLinks(mine)
    return () => hideMonthLinks(mine)
  }, [month, links])
  return null
}
