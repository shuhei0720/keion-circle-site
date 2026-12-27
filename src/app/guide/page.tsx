import type { Metadata } from 'next'
import { isAiConfigured } from '@/lib/ai'
import { isAdminRole, isSiteAdminRole } from '@/lib/roles'
import { getCurrentUser } from '@/lib/session'
import { GuideSection } from '@/features/guide/components/GuideSection'
import { ADMIN_TOPICS, ASSISTANT_ADMIN_TOPIC, ASSISTANT_TOPIC, MEMBER_TOPICS, SITE_ADMIN_TOPICS, type GuideTopic } from '@/features/guide/guide.content'

export const metadata: Metadata = { title: '使い方', description: 'BOLD 軽音 メンバーサイトの使い方。' }

export default async function GuidePage() {
  const role = (await getCurrentUser())?.role ?? ''
  const hasAi = isAiConfigured()
  const groups: { title: string; topics: GuideTopic[] }[] = [
    { title: 'メンバーの操作', topics: [...MEMBER_TOPICS, ...(hasAi ? [ASSISTANT_TOPIC] : [])] },
    ...(isAdminRole(role) ? [{ title: '管理者の操作', topics: [...ADMIN_TOPICS, ...(hasAi ? [ASSISTANT_ADMIN_TOPIC] : []), ...(isSiteAdminRole(role) ? SITE_ADMIN_TOPICS : [])] }] : []),
  ]
  return (
    <>
      <h1 className="page-title">使い方</h1>
      <nav aria-label="目次">
        <ul className="dot-list guide-toc">
          {groups.flatMap(({ topics }) =>
            topics.map((topic) => (
              <li key={topic.id}>
                <a href={`#${topic.id}`}>{topic.title}</a>
              </li>
            ))
          )}
        </ul>
      </nav>
      <p className="meta">動画は見本です。押すと止まります。手順の横の時刻から、その場面を見られます。</p>
      {groups.map(({ title, topics }) => (
        <section key={title}>
          <h2 className="section-title">{title}</h2>
          {topics.map((topic) => (
            <GuideSection key={topic.id} topic={topic} />
          ))}
        </section>
      ))}
    </>
  )
}
