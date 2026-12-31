import Form from 'next/form'
import Link from 'next/link'
import type { Actor } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { SEARCH_HITS, SEARCH_LENGTH, searchPublishedPosts } from '../posts.service'

/** 活動報告を探す欄 */
export function PostSearchForm({ query = '' }: { query?: string }) {
  return (
    <Form action="/posts" role="search" className="search-form">
      <input key={query} type="search" name="q" aria-label="活動報告を探す" placeholder="曲名・場所・名前" defaultValue={query} maxLength={SEARCH_LENGTH} enterKeyHint="search" />
      <button type="submit" className="btn">
        探す
      </button>
    </Form>
  )
}

/** 探した結果 */
export async function PostSearchPage({ viewer, query }: { viewer: Actor | null; query: string }) {
  const { hits, total } = await searchPublishedPosts(viewer, query)
  return (
    <>
      <h1 className="page-title">活動報告を探す</h1>
      <PostSearchForm query={query} />
      <p className="meta" role="status">
        {total === 0 ? '見つかりませんでした。' : `${total}件${total > SEARCH_HITS ? `（新しい順に${SEARCH_HITS}件まで）` : ''}`} <Link href="/posts">検索をやめる</Link>
      </p>
      {total === 0 && !viewer && <p className="meta">ログインすると、課題曲と場所でも探せます。</p>}
      {hits.length > 0 && (
        <ul className="line-list">
          {hits.map((hit) => (
            <li key={hit.id}>
              <p className="row-title">
                <Link href={`/posts/${hit.id}`}>{hit.title}</Link>
              </p>
              <p className="meta">{formatInstant(hit.createdAt, 'date')}</p>
              {hit.matches.map(({ label, before, hit: found, afterParts }) => (
                <p key={[label, before, found].join('\n')} className="small">
                  {label}: {before}
                  <mark>{found}</mark>
                  {afterParts.map((part, at) => (part.hit ? <mark key={at}>{part.text}</mark> : part.text))}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
