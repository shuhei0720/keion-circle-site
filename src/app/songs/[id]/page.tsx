import type { Metadata } from 'next'
import { SongPollDetailPage, songPollTitle } from '@/features/songs/components/SongPages'

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `曲の投票: ${await songPollTitle((await params).id)}` }
}

export default async function Page({ params }: Props) {
  return <SongPollDetailPage id={(await params).id} />
}
