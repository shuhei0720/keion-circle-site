import type { Metadata } from 'next'
import { PollDetailPage, pollTitle } from '@/features/polls/components/PollPages'

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string | string[] }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `日程調整: ${await pollTitle((await params).id)}` }
}

export default async function Page({ params, searchParams }: Props) {
  const { edit } = await searchParams
  return <PollDetailPage id={(await params).id} edit={typeof edit === 'string' ? edit : undefined} />
}
