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
        <p>活動報告に動画はありません。</p>
      ) : (
        <>
          {videos.length === 0 ? (
            <p>軽くする動画はありません（{total}本すべて処理済み）。</p>
          ) : (
            <>
              <p>
                動画 {total}本のうち <strong>{videos.length}本</strong>が、撮ったままの大きさです。軽くするとスマホでの再生が速くなります。
              </p>
              <ul className="dot-list" style={{ margin: '8px 0 16px' }}>
                <li>元の動画は残ります。「ダウンロード」で落とせるのも元の動画です。</li>
                <li>通信量が多いので、パソコンの Chrome と Wi-Fi を使ってください。</li>
                <li>長い動画は時間がかかります。途中でやめても、終わった分は残ります。</li>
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
