import type { Metadata } from 'next'
import { ScheduleNewPage } from '@/features/schedule/components/SchedulePages'

export const metadata: Metadata = { title: 'イベントを登録する' }

export default function Page() {
  return <ScheduleNewPage kind="event" />
}
