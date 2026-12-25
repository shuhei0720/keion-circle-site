import type { Metadata } from 'next'
import { ScheduleReportPage } from '@/features/schedule/components/SchedulePages'

export const metadata: Metadata = { title: '活動報告を書く' }

type Props = { params: Promise<{ id: string }> }

export default async function Page({ params }: Props) {
  return <ScheduleReportPage kind="activity" id={(await params).id} />
}
