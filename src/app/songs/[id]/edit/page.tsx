import type { Metadata } from 'next'
import { SongPollEditPage } from '@/features/songs/components/SongPages'

export const metadata: Metadata = { title: '曲の投票を編集する' }

type Props = { params: Promise<{ id: string }> }

export default async function Page({ params }: Props) {
  return <SongPollEditPage id={(await params).id} />
}
