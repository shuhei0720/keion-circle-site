import type { Metadata } from 'next'
import { PollDecidePage } from '@/features/polls/components/PollPages'

export const metadata: Metadata = { title: '日程を決める' }

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ option?: string }> }

export default async function Page({ params, searchParams }: Props) {
  return <PollDecidePage id={(await params).id} optionId={(await searchParams).option} />
}
