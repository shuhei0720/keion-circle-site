import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { isAdminRole } from '@/lib/roles'
import { getCurrentUser } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { ActionForm } from '@/components/ActionForm'
import { CommentForm } from '@/components/CommentForm'
import { CommentList } from '@/components/CommentList'
import { RichText } from '@/components/RichText'
import { CopyButton } from '@/components/CopyButton'
import { KeepInput } from '@/components/KeepInput'
import { SubmitButton } from '@/components/SubmitButton'
import { displayName } from '@/features/members/members.types'
import { PhotoGrid } from '@/features/media/components/PhotoGrid'
import { addPostCommentAction, deletePostAction, deletePostCommentAction } from '@/features/posts/posts.actions'
import { LikeButton } from '@/features/posts/components/LikeButton'
import { PostVideos } from '@/features/posts/components/PostVideos'
import { excerpt } from '@/features/posts/post-digest'
import { savePostSongsAction } from '@/features/posts/post-songs.actions'
import { getSongChoices, listPostSongs, listPostVideos } from '@/features/posts/post-songs.service'
import { buildPostCopyText } from '@/features/posts/posts.logic'
import { getPost, getPostNeighbors } from '@/features/posts/posts.service'
import type { PostDetail } from '@/features/posts/posts.types'
import { listsAllPeople } from '@/features/posts/report-template.logic'
import { schedulePath } from '@/features/schedule/schedule.logic'
import { youtubeState } from '@/features/youtube/youtube-connection.service'
import { removalNote } from '@/features/youtube/youtube.logic'

type Props = { params: Promise<{ id: string }> }

async function loadPost(id: string): Promise<{ post: PostDetail; user: Awaited<ReturnType<typeof getCurrentUser>> }> {
  const user = await getCurrentUser()
  try {
    return { post: await getPost(user, id), user }
  } catch (err) {
    if (err instanceof NotFoundError) notFound()
    throw err
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { post } = await loadPost((await params).id)
  return { title: post.title, description: excerpt(post.content, 100) }
}

export default async function PostPage({ params }: Props) {
  const { id } = await params
  const { post, user } = await loadPost(id)
  const admin = isAdminRole(user?.role)
  const [videos, neighbors, songs] = await Promise.all([listPostVideos(post), getPostNeighbors(post), listPostSongs(post)])
  const choices = user && admin && videos.length > 0 ? await getSongChoices(user, post) : null
  // 課題曲が無くなっても、付いている曲は直せるようにする
  const canEditSongs = admin && (choices !== null || songs.length > 0)
  const postUrl = `${siteBaseUrl()}/posts/${post.id}`

  // 消す前の確認に、YouTube の動画がどうなるかを書く
  const youtube = admin && videos.some(({ youtubeId }) => youtubeId) ? await youtubeState() : null
  return (
    <article className="entry">
      {post.status === 'draft' && (
        <p className="note">
          <strong>下書き</strong>（管理者にだけ表示） <Link href={`/posts/${post.id}/edit`}>編集して公開する</Link>
        </p>
      )}
      <p className="entry-date">{formatInstant(post.createdAt, 'full')}</p>
      <h1 className="entry-title">{post.title}</h1>

      <div className="entry-body">
        <RichText text={post.content} />

        {user && canEditSongs ? (
          <KeepInput name="video-songs" userId={user.id} notice="edit">
            <PostVideos videos={videos} songs={songs} editor={{ choices, action: savePostSongsAction.bind(null, post.id) }} canDownload={admin} />
          </KeepInput>
        ) : (
          <PostVideos videos={videos} songs={songs} editor={null} canDownload={admin} />
        )}

        <PhotoGrid urls={post.images} />

        {/* 本文に全員の名前が書いてあるときは、同じ名前をもう一度並べない */}
        {post.participants.length > 0 && !listsAllPeople(post.content, post.participants.map((person) => displayName(person))) && (
          <p className="meta" style={{ marginTop: 12 }}>
            参加メンバー（{post.participants.length}名）:{' '}
            {post.participants.map((person, index) => (
              <span key={person.id}>
                {index > 0 && '、'}
                {user ? <Link href={`/users/${person.id}`}>{displayName(person)}</Link> : displayName(person)}
              </span>
            ))}
          </p>
        )}
      </div>

      <div className="entry-footer">
        投稿者: {displayName(post.author)}
        {user && post.source && (
          <>
            <span className="sep">|</span>
            <Link href={schedulePath(post.source.kind, post.source.id)}>この日の予定</Link>
          </>
        )}
        {admin && (
          <>
            <span className="sep">|</span>
            <Link href={`/posts/${post.id}/edit`}>編集</Link>
            <span className="sep">|</span>
            <ActionForm action={deletePostAction.bind(null, post.id)} style={{ display: 'inline' }}>
              <SubmitButton className="linklike danger" confirm={{ text: `この活動報告を削除しますか？\n写真・動画・コメント・いいねも消えます。元に戻せません。${youtube ? `\n${removalNote(youtube)}。` : ''}`, yes: '削除する' }}>
                この報告を削除
              </SubmitButton>
            </ActionForm>
          </>
        )}
      </div>

      {post.status === 'published' && (
        <div className="button-row" style={{ marginTop: 12 }}>
          {user ? (
            <LikeButton postId={post.id} liked={post.likedByViewer} count={post.likeCount} />
          ) : (
            <span className="meta">いいね ({post.likeCount})</span>
          )}
          <CopyButton text={buildPostCopyText(post, postUrl)} className="btn">
            文面をコピー
          </CopyButton>
        </div>
      )}

      {post.status === 'published' && (
        <section id="comments">
          <h2 className="section-title">コメント ({post.comments.length})</h2>
          <CommentList comments={post.comments} viewer={user} deleteAction={deletePostCommentAction} />
          {user ? (
            <KeepInput name="comment" userId={user.id}>
              <CommentForm action={addPostCommentAction.bind(null, post.id)} />
            </KeepInput>
          ) : (
            <p className="meta" style={{ marginTop: 8 }}>
              コメントするには<Link href={`/auth/signin?callbackUrl=${encodeURIComponent(`/posts/${post.id}`)}`}>ログイン</Link>してください。
            </p>
          )}
        </section>
      )}

      <nav className="entry-nav" aria-label="ほかの活動報告">
        {neighbors.older && (
          <p>
            <span className="meta">前の報告</span> <Link href={`/posts/${neighbors.older.id}`}>« {neighbors.older.title}</Link>
          </p>
        )}
        {neighbors.newer && (
          <p>
            <span className="meta">次の報告</span> <Link href={`/posts/${neighbors.newer.id}`}>{neighbors.newer.title} »</Link>
          </p>
        )}
        <p>
          <Link href="/posts">活動報告の一覧へ</Link>
        </p>
      </nav>
    </article>
  )
}
