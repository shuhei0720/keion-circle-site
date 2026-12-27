import type { Metadata } from 'next'
import { GuestAnswerPage, guestPollTitle } from '@/features/polls/components/GuestAnswerPage'

type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ edit?: string | string[] }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  // 鍵を知っている人だけのページなので、検索に載せない。場所のリンクを押したときも、URL をほかのサイトへ送らない
  return { title: `日程調整: ${await guestPollTitle((await params).key)}`, robots: { index: false, follow: false }, referrer: 'strict-origin' }
}

export default async function Page({ params, searchParams }: Props) {
  const { edit } = await searchParams
  return <GuestAnswerPage shareKey={(await params).key} edit={typeof edit === 'string' ? edit : undefined} />
}
