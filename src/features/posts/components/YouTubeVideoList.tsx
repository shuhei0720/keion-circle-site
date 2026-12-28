import Link from 'next/link'
import { formatInstant } from '@/lib/wallclock'
import { formatDuration, isTrouble, thumbnailUrl, watchUrl } from '@/features/youtube/youtube.logic'
import type { VideoCondition } from '@/features/youtube/youtube.types'
import { deleteYouTubeVideoAction } from '../posts.actions'
import type { YouTubeVideo } from '../posts.types'
import { DeleteYouTubeVideo } from './DeleteYouTubeVideo'

const DAY_MS = 24 * 60 * 60 * 1000

const NOTES: Record<Exclude<VideoCondition['state'], 'blocked' | 'failed'>, string | null> = {
  ready: null,
  unknown: null,
  processing: 'YouTube で処理中',
  missing: 'YouTube にありません（YouTube 側で削除されています）',
  'other-channel': '前につないでいたチャンネルの動画です。サイトからは消せません。',
}

/** YouTube に上げた動画の一覧。状態と、付いている活動報告を出す。canDelete は、YouTube とつながっているか */
export function YouTubeVideoList({ videos, canDelete, now }: { videos: YouTubeVideo[]; canDelete: boolean; now: Date }) {
  return (
    <ul className="line-list video-list">
      {videos.map(({ id, title, createdAt, duration, post, replaces, move, hasPhotos, ...video }) => {
        // 移した直後で、まだ YouTube の一覧に出ないだけのもの
        const condition: VideoCondition = move === 'waiting' && video.condition.state === 'missing' ? { state: 'processing' } : video.condition
        const note = 'reason' in condition ? condition.reason : NOTES[condition.state]
        return (
          <li key={id}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumbnailUrl(id)} alt="" width={128} height={72} loading="lazy" />
            <div>
              <a href={watchUrl(id)} target="_blank" rel="noreferrer">
                {title}
              </a>
              <div className="meta">
                {formatInstant(createdAt, 'date')}
                {duration !== null && ` ・ ${formatDuration(duration)}`}
                {condition.state === 'processing' && ` ・ ${note}`}
              </div>
              {note && condition.state !== 'processing' && <p className={isTrouble(condition) ? 'video-trouble' : 'meta'}>{note}</p>}
              {post ? (
                <div>
                  報告: <Link href={`/posts/${post.id}`}>{post.title}</Link>
                  <span className="sep">|</span>
                  <Link href={`/posts/${post.id}/edit`} aria-label={`${post.title} を編集`}>
                    編集
                  </Link>
                  {hasPhotos && condition.state !== 'other-channel' && (
                    <div>
                      <Link href={`/posts/videos/${id}`} aria-label={`${title} のサムネを変える`}>
                        サムネを変える
                      </Link>
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  {replaces ? (
                    <>
                      報告: <Link href={`/posts/${replaces.id}`}>{replaces.title}</Link>（{move === 'waiting' ? '処理が終わると入れ替わります' : '元の動画のままです'}）
                    </>
                  ) : (
                    'どの報告にも付いていません'
                  )}
                  {condition.state !== 'other-channel' && canDelete && move !== 'waiting' && (
                    <>
                      <span className="sep">|</span>
                      <DeleteYouTubeVideo
                        action={deleteYouTubeVideoAction.bind(null, id, condition.state === 'missing')}
                        title={title}
                        recent={now.getTime() - createdAt.getTime() < DAY_MS}
                        missing={condition.state === 'missing'}
                      />
                    </>
                  )}
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
