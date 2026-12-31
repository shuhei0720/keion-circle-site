// サイトの枠（ナビ・サイドバー）と、月のカレンダーで使う純粋関数。
import { dayKey } from '@/lib/wallclock'

/** 題名に添える名乗り */
export const SITE_DESC = '大阪軽音部のメンバーサイト'

type CalendarCell = { day: number; key: string } | null

/**
 * 月のカレンダーを、日曜始まりの週ごとの配列にする。
 * @param month `2027-01` 形式
 */
export function buildCalendarWeeks(month: string): CalendarCell[][] {
  const [year, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, m - 1, 1))
  const daysInMonth = new Date(Date.UTC(year, m, 0)).getUTCDate()
  const cells: CalendarCell[] = Array.from({ length: first.getUTCDay() }, () => null)
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, key: dayKey(new Date(Date.UTC(year, m - 1, day))) })
  }
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: CalendarCell[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** 前後の月（`2027-01` → `2026-12` / `2027-02`） */
export function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number)
  const shifted = new Date(Date.UTC(year, m - 1 + delta, 1))
  return dayKey(shifted).slice(0, 7)
}

/** `2027-01` 形式の年月か。URL から来るので、日付として扱えない年（0000 や 9999 など）は通さない */
export function isMonthKey(value: unknown): value is string {
  return typeof value === 'string' && /^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(value)
}

/**
 * サイドバーのカレンダーに出す月。「月ごとの予定」（/schedule?month=…）を見ている間は、その月。ほかのページでは今月
 * @param asked URL の month の値（全部）。ページと同じく、1つだけで、月として読めるときに使う
 * @param page 「月ごとの予定」のページが、いま出している月（まだ分からなければ null）。URL から決まらないときに使う
 * @param current 今月（枠を作ったときのもの。開いたまま日をまたぐと、古い）
 */
export function calendarMonth(pathname: string, { asked, page, current }: { asked: string[]; page: string | null; current: string }): string {
  if (pathname !== '/schedule') return current
  return asked.length === 1 && isMonthKey(asked[0]) ? asked[0] : (page ?? current)
}

/** ナビのどの項目が「いまいる場所」か */
export function isCurrentSection(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** サイトの配色。light = 標準（明るい背景）、purple = 紫の配色（元のサイトに近い） */
export type Theme = 'light' | 'purple'

/** 選んだ配色を端末に覚えさせるときの名前（localStorage） */
export const THEME_STORAGE_KEY = 'bold-theme'

/** 覚えていた値から配色を決める。覚えていない・知らない値のときは標準にする */
export function themeFromStored(value: string | null | undefined): Theme {
  return value === 'purple' ? 'purple' : 'light'
}

/**
 * ページを描く前に、覚えている配色を <html data-theme> に付けるスクリプト（<head> に直接置く）。
 * 描いたあとに付けると、標準の配色が一瞬見えてから切り替わってしまう。
 * 保存先が使えない端末（プライベートブラウズなど）では、何もせず標準の配色のままにする。
 */
export const THEME_BOOT_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})==='purple')document.documentElement.dataset.theme='purple'}catch(e){}`
