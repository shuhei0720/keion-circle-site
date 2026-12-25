import type { Metadata } from 'next'
import { PollEditPage } from '@/features/polls/components/PollPages'

export const metadata: Metadata = { title: '日程調整を編集する' }

type Props = { params: Promise<{ id: string }> }

export default async function Page({ params }: Props) {
  return <PollEditPage id={(await params).id} />
}
