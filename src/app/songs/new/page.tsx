import type { Metadata } from 'next'
import { SongPollNewPage } from '@/features/songs/components/SongPages'

export const metadata: Metadata = { title: '曲の投票を作る' }

export default function Page() {
  return <SongPollNewPage />
}
