import type { Metadata } from 'next'
import { CandidateEditPage } from '@/features/songs/components/SongPages'

export const metadata: Metadata = { title: '候補を編集する' }

type Props = { params: Promise<{ id: string; candidateId: string }> }

export default async function Page({ params }: Props) {
  return <CandidateEditPage {...await params} />
}
