import Link from 'next/link'
import { formatInstant } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
import { PhotoGrid } from '@/features/media/components/PhotoGrid'
import { digestPost, excerpt } from '../post-digest'
import type { PostListItem } from '../posts.types'

/** 一覧に出す活動報告1件（日付・題名・本文の冒頭・写真か動画の小さな一覧） */
export function PostEntry({ post }: { post: PostListItem }) {
  const href = `/posts/${post.id}`
  const { facts, text } = digestPost(post.content)
  const media = [
    post.images.length > 0 ? `写真 ${post.images.length}枚` : null,
    post.videoUrls.length > 0 ? `動画 ${post.videoUrls.length}本` : null,
    post.youtubeUrls.length > 0 ? `YouTube ${post.youtubeUrls.length}本` : null,
  ].filter(Boolean)
  return (
    <article className="entry">
      <p className="entry-date">{formatInstant(post.createdAt, 'date')}</p>
      <h2 className="entry-title">
        <Link href={href}>{post.title}</Link>
      </h2>
      <div className="entry-body">
        {facts.length > 0 && <p className="meta">開催: {facts.join(' ・ ')}</p>}
        {text && <p>{excerpt(post.content, 140)}</p>}
        <PhotoGrid urls={post.images} limit={4} moreHref={href} />
        {post.posterUrls.length > 0 && (
          <div className="photo-grid">
            {post.posterUrls.slice(0, 4).map((url, index) => (
              <Link key={url} href={href} aria-label={`${post.title}の動画 ${index + 1} を見る`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" loading="lazy" decoding="async" />
                <span className="play-mark" aria-hidden="true">
                  ▶
                </span>
              </Link>
            ))}
          </div>
        )}
        {media.length > 0 && <p className="meta">［{media.join(' ・ ')}］</p>}
        <p>
          <Link href={href}>続きを読む »</Link>
        </p>
      </div>
      <p className="entry-footer">
        投稿者: {displayName(post.author)}
        <span className="sep">|</span>
        <Link href={`${href}#comments`}>コメント ({post.commentCount})</Link>
        <span className="sep">|</span>
        いいね ({post.likeCount})
      </p>
    </article>
  )
}
