import type { Metadata } from 'next'
import { PollDetailPage, pollTitle } from '@/features/polls/components/PollPages'

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `日程調整: ${await pollTitle((await params).id)}` }
}

export default async function Page({ params }: Props) {
  return <PollDetailPage id={(await params).id} />
}
