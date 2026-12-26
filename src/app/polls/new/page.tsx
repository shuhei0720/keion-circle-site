import type { Metadata } from 'next'
import { PollNewPage } from '@/features/polls/components/PollPages'

export const metadata: Metadata = { title: '日程調整を作る' }

export default function Page() {
  return <PollNewPage />
}
