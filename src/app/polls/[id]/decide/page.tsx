import type { Metadata } from 'next'
import { PollDecidePage } from '@/features/polls/components/PollPages'

export const metadata: Metadata = { title: '日程を決める' }

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ option?: string | string[] }> }

export default async function Page({ params, searchParams }: Props) {
  const { option } = await searchParams
  return <PollDecidePage id={(await params).id} option={typeof option === 'string' ? option : undefined} />
}
