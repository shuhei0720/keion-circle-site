import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { requireAdminUser } from '@/lib/session'
import { ThumbnailChoices } from '@/features/posts/components/ThumbnailChoices'
import { getThumbnailChoices } from '@/features/posts/post-thumbnails.service'
import { chooseThumbnailAction } from '@/features/posts/posts.actions'
import { thumbnailMark } from '@/features/youtube/thumbnail/thumbnail.logic'

export const metadata: Metadata = { title: 'サムネの写真' }

type Props = { params: Promise<{ id: string }> }

export default async function VideoThumbnailPage({ params }: Props) {
  const { id } = await params
  const user = await requireAdminUser(`/posts/videos/${id}`)
  const { post, text, current, own, others } = await getThumbnailChoices(user, id).catch((err) => {
    if (err instanceof NotFoundError) notFound()
    throw err
  })
  const groups = [
    { title: 'この動画の写真', photos: own },
    { title: '同じ報告の、ほかの動画の写真', photos: others },
  ].filter(({ photos }) => photos.length > 0)
  return (
    <>
      <h1 className="page-title">サムネの写真</h1>
      <p>
        報告: <Link href={`/posts/${post.id}`}>{post.title}</Link>
      </p>
      {current && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="thumbnail-now" src={`/api/youtube/thumbnails/${id}?v=${thumbnailMark(current, text)}`} alt={`いまのサムネ: ${text.main} ${text.sub}`} width={1920} height={1080} />
      )}
      {!post.published && <p className="note">下書きの動画です。報告を公開すると、YouTube に付きます。</p>}
      {groups.length > 0 ? <ThumbnailChoices action={chooseThumbnailAction.bind(null, id)} current={current} groups={groups} /> : <p>写真がまだありません。「動画の管理」でサムネを付けると、ここで選べます。</p>}
      <p style={{ marginTop: 20 }}>
        <Link href="/posts/videos">« 動画の管理へ</Link>
      </p>
    </>
  )
}
