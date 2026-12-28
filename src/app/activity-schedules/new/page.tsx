import type { Metadata } from 'next'
import { ScheduleNewPage } from '@/features/schedule/components/SchedulePages'

export const metadata: Metadata = { title: '練習を登録する' }

type Props = { searchParams: Promise<{ from?: string | string[] }> }

export default async function Page({ searchParams }: Props) {
  return <ScheduleNewPage kind="activity" from={(await searchParams).from} />
}
