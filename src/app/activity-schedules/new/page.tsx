import type { Metadata } from 'next'
import { ScheduleNewPage } from '@/features/schedule/components/SchedulePages'

export const metadata: Metadata = { title: '活動の予定を登録する' }

export default function Page() {
  return <ScheduleNewPage kind="activity" />
}
