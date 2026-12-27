import type { Metadata } from 'next'
import { PollDecidePage } from '@/features/polls/components/PollPages'

export const metadata: Metadata = { title: '日程を決める' }

type Props = { params: Promise<{ id: string }> }

export default async function Page({ params }: Props) {
  return <PollDecidePage id={(await params).id} />
}
