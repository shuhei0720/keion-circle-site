import type { Metadata } from 'next'
import { ScheduleEditPage } from '@/features/schedule/components/SchedulePages'

export const metadata: Metadata = { title: '予定を編集する' }

type Props = { params: Promise<{ id: string }> }

export default async function Page({ params }: Props) {
  return <ScheduleEditPage kind="activity" id={(await params).id} />
}
