import Link from 'next/link'
import { formatInstant } from '@/lib/wallclock'
import { CommentCount } from '@/components/CommentCount'
import { Mark } from '@/components/Mark'
import { displayName } from '@/features/members/members.types'
import { digestPost, excerpt } from '../post-digest'
import type { PostListItem } from '../posts.types'
import { LikeButton } from './LikeButton'
import { PostAlbum } from './PostAlbum'

/** 一覧に出す活動報告1件（日付・題名・写真と動画・本文の冒頭） */
export function PostEntry({ post, eager = false }: { post: PostListItem; eager?: boolean }) {
  const href = `/posts/${post.id}`
  const { facts, text } = digestPost(post.content)
  const media = [
    post.images.length > 0 && (
      <>
        <Mark emoji="📷" label="写真" /> {post.images.length}枚
      </>
    ),
    post.videoUrls.length > 0 && (
      <>
        <Mark emoji="🎬" label="動画" /> {post.videoUrls.length}本
      </>
    ),
    post.youtubeUrls.length > 0 && <>YouTube {post.youtubeUrls.length}本</>,
  ].filter(Boolean)
  return (
    <article className="entry">
      <p className="entry-date">{formatInstant(post.createdAt, 'date')}</p>
      <h2 className="entry-title">
        <Link href={href}>{post.title}</Link>
      </h2>
      <div className="entry-body">
        {facts.length > 0 && <p className="meta">開催: {facts.join(' ・ ')}</p>}
        <PostAlbum title={post.title} href={href} images={post.images} posterUrls={post.posterUrls} eager={eager} />
        {text && <p>{excerpt(post.content, 140)}</p>}
        {media.length > 0 && (
          <p className="meta">
            {media.map((item, index) => (
              <span key={index}>
                {index > 0 && ' ・ '}
                {item}
              </span>
            ))}
          </p>
        )}
        <p>
          <Link href={href}>続きを読む »</Link>
        </p>
      </div>
      <div className="entry-footer">
        投稿者: {displayName(post.author)}
        <span className="sep">|</span>
        <CommentCount href={href} count={post.commentCount} />
        {post.likedByViewer === null ? (
          <>
            <span className="sep">|</span>
            いいね ({post.likeCount})
          </>
        ) : (
          <LikeButton postId={post.id} liked={post.likedByViewer} count={post.likeCount} inList />
        )}
      </div>
    </article>
  )
}
