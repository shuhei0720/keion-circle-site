import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { PollForm } from '@/features/polls/components/PollForm'

export const metadata: Metadata = { title: '日程調整を作る' }

export default async function NewPollPage() {
  await requireUser('/polls/new')
  return (
    <>
      <h1 className="page-title">日程調整を作る</h1>
      <PollForm cancelHref="/polls" defaults={{ id: null, version: null, title: '', description: '', kind: 'activity', location: '', locationUrl: '', deadline: '', options: [] }} />
    </>
  )
}
