import type { Metadata } from 'next'
import { SongPollDecidePage } from '@/features/songs/components/SongPages'

export const metadata: Metadata = { title: '曲を決める' }

type Props = { params: Promise<{ id: string }> }

export default async function Page({ params }: Props) {
  return <SongPollDecidePage id={(await params).id} />
}
