import type { Metadata } from 'next'
import { requireAdminUser } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { VideoLightener } from '@/features/posts/components/VideoLightener'
import { listPostVideosToLighten } from '@/features/posts/post-videos.service'

export const metadata: Metadata = { title: '動画を軽くする' }

export default async function PostVideosPage() {
  const user = await requireAdminUser('/posts/videos')
  const { videos, total } = await listPostVideosToLighten(user)
  return (
    <>
      <h1 className="page-title">動画を軽くする</h1>
      {total === 0 ? (
        <p>活動報告に付いている動画は、まだありません。</p>
      ) : (
        <>
          {videos.length === 0 ? (
            <p>活動報告の動画 {total} 本は、すべて再生しやすい形になっています。</p>
          ) : (
            <>
              <p>
                活動報告の動画 {total} 本のうち、<strong>{videos.length} 本</strong>は、撮ったままの大きさです。軽くすると、スマホでもすぐ再生が始まり、途中で止まりにくくなります。
              </p>
              <ul className="dot-list" style={{ margin: '8px 0 16px' }}>
                <li>元の動画は消えません。報告の「ダウンロード」からは、元のきれいな動画を受け取れます。</li>
                <li>動画を読み込んで、もう一度送るので、通信量が多くなります。パソコンの Chrome を、Wi-Fi につないで使ってください。</li>
                <li>長い動画ほど時間がかかります。1本だけ試しても、途中でやめても大丈夫です。</li>
              </ul>
            </>
          )}
          {/* 最後の1本が終わって一覧が空になっても、結果を見せ続けるため、いつも同じ場所に置く */}
          <VideoLightener videos={videos.map(({ postDate, ...video }) => ({ ...video, dateText: formatInstant(postDate, 'date') }))} />
        </>
      )}
    </>
  )
}
