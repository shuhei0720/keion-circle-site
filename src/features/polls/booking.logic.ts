// 日程を決めるときの「スタジオの予約」［これから・済み］の決まり（純粋関数）。
import { ValidationError } from '@/lib/errors'
import type { ScheduleKind } from '@/features/schedule/schedule.types'

export const BOOKING_LABEL = 'スタジオの予約'
/** サイトからは予約したか分からないので、決める人に選んでもらう */
export const BOOKING_CHOICES = [
  { value: 'todo', label: 'これから' },
  { value: 'done', label: '済み' },
] as const
export type Booking = (typeof BOOKING_CHOICES)[number]['value']

/**
 * 予約がこれからか済みかを聞くか。画面・サーバー・AI の道具が、同じ条件で決める。
 * ライブの会場はスタジオではない。過ぎた日（isPast）の予約は、もうすることが無い
 */
export function asksBooking({ kind, location, isPast }: { kind: ScheduleKind; location: string | null; isPast: boolean }): boolean {
  return kind === 'activity' && Boolean(location?.trim()) && !isPast
}

export function parseBooking(raw: unknown): Booking {
  const choice = BOOKING_CHOICES.find(({ value }) => value === raw)
  if (!choice) throw new ValidationError(`${BOOKING_LABEL}が「これから」か「済み」かを選んでください`)
  return choice.value
}
