import type { Metadata } from 'next'
import { isPreviewSite } from '@/lib/deployment'
import { isSiteAdminRole } from '@/lib/roles'
import { requireAdminUser } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { DeleteOriginals } from '@/features/posts/components/DeleteOriginals'
import { ThumbnailMaker } from '@/features/posts/components/ThumbnailMaker'
import { VideoLightener } from '@/features/posts/components/VideoLightener'
import { VideoMover } from '@/features/posts/components/VideoMover'
import { YouTubeVideoList } from '@/features/posts/components/YouTubeVideoList'
import { listMovableVideos } from '@/features/posts/post-video-move.service'
import { listPostVideosToLighten, listYouTubeVideos } from '@/features/posts/post-videos.service'
import { deleteMovedOriginalsAction } from '@/features/posts/posts.actions'
import { videosWithoutThumbnail } from '@/features/posts/posts.logic'
import { YouTubeConnection } from '@/features/youtube/components/YouTubeConnection'
import { connectMessage, isTrouble } from '@/features/youtube/youtube.logic'
import { youtubeRedirectUri } from '@/features/youtube/youtube-connection.service'
import type { MoveStage } from '@/features/youtube/youtube.types'

export const metadata: Metadata = { title: '動画の管理' }

type Props = { searchParams: Promise<{ youtube?: string | string[] }> }

export default async function PostVideosPage({ searchParams }: Props) {
  const user = await requireAdminUser('/posts/videos')
  const now = new Date()
  const [params, youtube] = await Promise.all([searchParams, listYouTubeVideos(user, now)])
  const connected = youtube.connection !== null && !youtube.connection.expired
  const canMove = connected && !isPreviewSite()
  // つながっていれば YouTube へ移せるので、サイトの中で軽くする必要は無い
  const [movable, site] = await Promise.all([canMove ? listMovableVideos(user) : [], connected ? null : listPostVideosToLighten(user)])
  const result = connectMessage(params.youtube)
  // つないだあとで切ったら、「つなぎました」は消す
  const message = result?.ok && !connected ? null : result
  const count = (stage: MoveStage) => youtube.videos.filter((video) => video.move === stage).length
  // まだ入れ替わっていない動画は、報告では元の動画を再生できる
  const troubles = youtube.videos.filter((video) => !video.replaces && isTrouble(video.condition)).length
  const [waiting, kept, broken] = [count('waiting'), count('kept'), count('broken')]
  const switched = youtube.videos.filter((video) => video.move === 'switched')
  // サムネ用の写真は、元の動画から取るほうがきれい。取り終わるまで、元の動画を消させない
  const disposable = switched.filter((video) => video.hasPhotos).map((video) => video.id)
  const bare = canMove ? videosWithoutThumbnail(youtube.videos) : []
  const channelId = canMove ? youtube.connection?.channelId : undefined
  const moving = channelId && movable.length + waiting + kept + broken + switched.length > 0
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
        <YouTubeConnection connection={youtube.connection} longUploads={youtube.longUploads} canConnect={isSiteAdminRole(user.role)} preview={isPreviewSite()} redirectUri={youtubeRedirectUri()} />
      </div>
      {youtube.problem && !youtube.connection?.expired && <p className="note-error">{youtube.problem}</p>}
      {troubles > 0 && <p className="note-error">再生できない動画が{troubles}本あります。</p>}

      {/* 最後の1本に付けて一覧が空になっても、結果を見せ続けるため、いつも同じ場所に置く */}
      <ThumbnailMaker videos={bare.map(({ postDate, ...video }) => ({ ...video, dateText: formatInstant(postDate, 'date') }))} />

      {moving && (
        <>
          <h2 className="section-title">サイトに保存した動画を移す</h2>
          {movable.length === 0 && <p>移していない動画はありません。</p>}
          {kept > 0 && <p className="note-error">移しても使えなかった動画が{kept}本あります。報告は元の動画のままです。理由は下の一覧に出ています。</p>}
          {/* 最後の1本を移して一覧が空になっても、結果を見せ続けるため、いつも同じ場所に置く */}
          <VideoMover videos={movable.map(({ postDate, ...video }) => ({ ...video, dateText: formatInstant(postDate, 'date') }))} owner={{ userId: user.id, channelId }} waiting={waiting} recheck={broken > 0} />
          {disposable.length > 0 && <DeleteOriginals action={deleteMovedOriginalsAction.bind(null, disposable)} count={disposable.length} />}
          <h2 className="section-title">YouTube の動画（{videos.length}本）</h2>
        </>
      )}
      {videos.length > 0 ? (
        <YouTubeVideoList videos={videos} canDelete={connected} now={now} />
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
