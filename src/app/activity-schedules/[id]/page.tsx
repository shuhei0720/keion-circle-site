import type { Metadata } from 'next'
import { ScheduleDetailPage, scheduleTitle } from '@/features/schedule/components/SchedulePages'

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: await scheduleTitle('activity', (await params).id) }
}

export default async function Page({ params }: Props) {
  return <ScheduleDetailPage kind="activity" id={(await params).id} />
}
