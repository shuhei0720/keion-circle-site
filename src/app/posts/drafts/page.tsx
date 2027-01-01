import type { Metadata } from 'next'
import Link from 'next/link'
import { requireAdminUser } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { listDrafts } from '@/features/posts/posts.service'

export const metadata: Metadata = { title: '下書きの一覧' }

export default async function DraftsPage() {
  const user = await requireAdminUser('/posts/drafts')
  const drafts = await listDrafts(user)
  return (
    <>
      <h1 className="page-title">下書きの一覧</h1>
      <p className="meta" style={{ marginBottom: 12 }}>
        未公開の活動報告（管理者にだけ表示）
      </p>
      {drafts.length === 0 ? (
        <p>なし</p>
      ) : (
        <ul className="line-list">
          {drafts.map((post) => (
            <li key={post.id}>
              <Link href={`/posts/${post.id}/edit`} className="row-link">
                {post.title}
              </Link>
              <div className="meta">
                {formatInstant(post.savedAt, 'short')} に保存
                <span className="sep">|</span>
                <Link href={`/posts/${post.id}`}>表示</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p style={{ marginTop: 16 }}>
        <Link href="/posts/new">活動報告を書く</Link>
      </p>
    </>
  )
}
