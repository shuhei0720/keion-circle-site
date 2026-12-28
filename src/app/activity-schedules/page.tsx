import type { Metadata } from 'next'
import { ScheduleListPage, type ListSearchParams } from '@/features/schedule/components/ScheduleListPage'

export const metadata: Metadata = { title: '練習' }

export default async function Page({ searchParams }: { searchParams: Promise<ListSearchParams> }) {
  const { past } = await searchParams
  return <ScheduleListPage kind="activity" past={past} />
}
