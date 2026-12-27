import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import Link from 'next/link'
import { isAdminRole } from '@/lib/roles'
import { getCurrentUser } from '@/lib/session'
import { PostEntry } from '@/features/posts/components/PostEntry'
import { PostSearchForm, PostSearchPage } from '@/features/posts/components/PostSearch'
import { monthLabel, monthRange } from '@/features/posts/posts.logic'
import { listPostEntries } from '@/features/posts/posts.service'

export const metadata: Metadata = { title: '活動報告' }

type Props = { searchParams: Promise<{ month?: string; page?: string; q?: string | string[] }> }

export default async function PostsPage({ searchParams }: Props) {
  const params = await searchParams
  const user = await getCurrentUser()
  const words = typeof params.q === 'string' ? params.q.trim() : ''
  if (words) return <PostSearchPage viewer={user} query={words} />

  const month = monthRange(params.month) ? params.month! : null
  const result = await listPostEntries(user, { month, page: Number(params.page) })
  const query = (page: number) => {
    const q = new URLSearchParams()
    if (month) q.set('month', month)
    if (page > 1) q.set('page', String(page))
    const text = q.toString()
    return text ? `/posts?${text}` : '/posts'
  }
  // 存在しないページ番号（報告を消して減ったあとの古いリンクなど）は、最後のページへ送る
  if (result.page > result.pages) redirect(query(result.pages))

  return (
    <>
      <h1 className="page-title">活動報告{month ? `（${monthLabel(month)}）` : ''}</h1>

      {user && isAdminRole(user.role) && (
        <p className="button-row page-actions">
          <Link href="/posts/new" className="btn btn-primary">
            活動報告を書く
          </Link>
          <Link href="/posts/drafts" className="btn">
            下書きの一覧
          </Link>
        </p>
      )}
      <PostSearchForm />
      {month && (
        <p className="meta" style={{ marginBottom: 12 }}>
          {result.total}件 <Link href="/posts">すべての月を見る</Link>
        </p>
      )}

      {result.items.length === 0 ? (
        <p>活動報告はありません。</p>
      ) : (
        result.items.map((post, index) => <PostEntry key={post.id} post={post} eager={index === 0} />)
      )}

      {result.pages > 1 && (
        <p style={{ textAlign: 'center' }}>
          {result.page > 1 ? <Link href={query(result.page - 1)}>« 新しい報告</Link> : <span className="meta">« 新しい報告</span>}
          <span className="sep">|</span>
          {result.page} / {result.pages} ページ
          <span className="sep">|</span>
          {result.page < result.pages ? <Link href={query(result.page + 1)}>古い報告 »</Link> : <span className="meta">古い報告 »</span>}
        </p>
      )}
    </>
  )
}
