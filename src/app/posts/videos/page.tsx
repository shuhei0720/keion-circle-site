import type { Metadata } from 'next'
import { isPreviewSite } from '@/lib/deployment'
import { isSiteAdminRole } from '@/lib/roles'
import { requireAdminUser } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { DeleteOriginals } from '@/features/posts/components/DeleteOriginals'
import { VideoLightener } from '@/features/posts/components/VideoLightener'
import { VideoMover } from '@/features/posts/components/VideoMover'
import { YouTubeVideoList, isTrouble } from '@/features/posts/components/YouTubeVideoList'
import { listMovableVideos } from '@/features/posts/post-video-move.service'
import { listPostVideosToLighten, listYouTubeVideos } from '@/features/posts/post-videos.service'
import { YouTubeConnection } from '@/features/youtube/components/YouTubeConnection'
import { connectMessage } from '@/features/youtube/youtube.logic'
import { youtubeRedirectUri } from '@/features/youtube/youtube-connection.service'

export const metadata: Metadata = { title: '動画の管理' }

type Props = { searchParams: Promise<{ youtube?: string | string[] }> }

export default async function PostVideosPage({ searchParams }: Props) {
  const user = await requireAdminUser('/posts/videos')
  const [params, youtube] = await Promise.all([searchParams, listYouTubeVideos(user)])
  const connected = youtube.connection !== null && !youtube.connection.expired
  const canMove = connected && !isPreviewSite()
  // つながっていれば YouTube へ移せるので、サイトの中で軽くする必要は無い
  const [movable, site] = await Promise.all([canMove ? listMovableVideos(user) : [], connected ? null : listPostVideosToLighten(user)])
  const message = connectMessage(params.youtube)
  // 入れ替えを待っている動画は、報告では元の動画を再生できる
  const troubles = youtube.videos.filter((video) => !video.replaces && isTrouble(video.condition)).length
  const waiting = youtube.videos.filter((video) => video.replaces && !isTrouble(video.condition)).length
  const originals = youtube.videos.filter((video) => video.sourceUrl && video.post && !video.replaces && video.condition.state === 'ready').length
  const moving = canMove && movable.length + waiting + originals > 0
  // 付いていないもの（消し忘れ）を先に見せる
  const videos = [...youtube.videos.filter((video) => !video.post), ...youtube.videos.filter((video) => video.post)]
  return (
    <>
      <h1 className="page-title">動画の管理</h1>
      {message && (
        <p className={message.ok ? 'note' : 'note-error'} role={message.ok ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}

      <h2 className="section-title">YouTube</h2>
      <div className="connection">
        <YouTubeConnection connection={youtube.connection} canConnect={isSiteAdminRole(user.role)} preview={isPreviewSite()} redirectUri={youtubeRedirectUri()} />
      </div>
      {youtube.problem && !youtube.connection?.expired && <p className="note-error">{youtube.problem}</p>}
      {troubles > 0 && <p className="note-error">再生できない動画が{troubles}本あります。</p>}

      {moving && (
        <>
          <h2 className="section-title">サイトに保存した動画を移す</h2>
          {movable.length === 0 && <p>移していない動画はありません。</p>}
          {/* 最後の1本を移して一覧が空になっても、結果を見せ続けるため、いつも同じ場所に置く */}
          <VideoMover videos={movable.map(({ postDate, ...video }) => ({ ...video, dateText: formatInstant(postDate, 'date') }))} waiting={waiting} />
          {originals > 0 && <DeleteOriginals count={originals} />}
          <h2 className="section-title">YouTube の動画（{videos.length}本）</h2>
        </>
      )}
      {videos.length > 0 ? (
        <YouTubeVideoList videos={videos} canDelete={connected} now={new Date()} />
      ) : (
        youtube.connection && <p>サイトから上げた動画はまだありません。</p>
      )}

      {site && site.total > 0 && (
        <>
          <h2 className="section-title">サイトに保存した動画（{site.total}本）</h2>
          {site.videos.length === 0 ? (
            <p>軽くする動画はありません（すべて処理済み）。</p>
          ) : (
            <>
              <p>
                <strong>{site.videos.length}本</strong>が、撮ったままの大きさです。軽くするとスマホでの再生が速くなります。
              </p>
              <ul className="dot-list" style={{ margin: '8px 0 16px' }}>
                <li>元の動画は残ります。「ダウンロード」で落とせるのも元の動画です。</li>
                <li>通信量が多いので、パソコンの Chrome と Wi-Fi を使ってください。</li>
                <li>長い動画は時間がかかります。途中でやめても、終わった分は残ります。</li>
              </ul>
            </>
          )}
          {/* 最後の1本が終わって一覧が空になっても、結果を見せ続けるため、いつも同じ場所に置く */}
          <VideoLightener videos={site.videos.map(({ postDate, ...video }) => ({ ...video, dateText: formatInstant(postDate, 'date') }))} />
        </>
      )}
    </>
  )
}
