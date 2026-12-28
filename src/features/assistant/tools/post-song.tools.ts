// 活動報告の動画に、演奏した曲を付ける道具。足すだけで、外す・直すのは画面で行う。
import { ValidationError } from '@/lib/errors'
import { formatDuration } from '@/features/media/media.logic'
import { notifySongsAdded } from '@/features/posts/post-notices.service'
import { parseStart, parseVideoSongs } from '@/features/posts/post-songs.logic'
import { getSongChoices, listPostSongs, listPostVideos, savePostSongs } from '@/features/posts/post-songs.service'
import { syncPostThumbnails } from '@/features/posts/post-thumbnails.service'
import type { PlayableVideo, VideoSong } from '@/features/posts/post-songs.types'
import { getPost } from '@/features/posts/posts.service'
import { ID_SCHEMA, requiredText, type AssistantTool } from './tool'

/** 「動画: 0:05 曲名」の行 */
const songText = (song: VideoSong, videos: PlayableVideo[]) => `${videos.find(({ url }) => url === song.videoUrl)?.label}　${formatDuration(song.start)}　${song.title}`

function readSongs(raw: unknown, videos: PlayableVideo[]): Partial<VideoSong>[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new ValidationError('付ける曲を songs に入れてください')
  return raw.map((item: Partial<Record<'video' | 'title' | 'start', unknown>> | null) => {
    const video = videos.find(({ label }) => label === item?.video)
    if (!video) throw new ValidationError(`video は、get_post の videos_list の label（${videos.map(({ label }) => label).join('、')}）から選んでください`)
    const start = parseStart(String(item?.start ?? ''))
    if (start === null) throw new ValidationError('start は、4:30 のように書いてください')
    return { videoUrl: video.url, title: String(item?.title ?? ''), start }
  })
}

export const postSongTools: AssistantTool[] = [
  {
    name: 'add_video_songs',
    description:
      '公開済みか下書きの活動報告の動画に、演奏した曲と、その曲が始まる位置を付ける。曲を押すとそこから再生でき、弾いた人の演奏のページにも出る。付けられるのは get_post の song_choices の曲だけ。始まりの位置は利用者に聞く（動画の中身は分からないので、推測しない）。もう付いている曲はそのまま残る。直す・外すのは、活動報告のページの「動画の曲を直す」。実行の前に、画面で利用者の確認が入る。',
    properties: {
      id: ID_SCHEMA,
      songs: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            video: { type: 'string', description: 'どの動画か。get_post の videos_list の label のとおりに書く' },
            title: { type: 'string', description: '曲名。song_choices のとおりに書く' },
            start: { type: 'string', description: '動画の中で曲が始まる位置。例: 4:30、1:02:03' },
          },
          required: ['video', 'title', 'start'],
        },
      },
    },
    required: ['id', 'songs'],
    adminOnly: true,
    status: '動画に曲を付ける準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const post = await getPost(ctx.actor, requiredText(input, 'id'))
      const [videos, choices, base] = await Promise.all([listPostVideos(post), getSongChoices(ctx.actor, post), listPostSongs(post)])
      if (videos.length === 0) throw new ValidationError('この活動報告には動画がありません')
      const titles = [...(choices?.titles ?? []), ...base.map(({ title }) => title)]
      const added = parseVideoSongs(readSongs(input.songs, videos), { videoUrls: videos.map(({ url }) => url), titles })
      // もう付いている曲と、同じ位置に重ならないか
      const songs = parseVideoSongs([...base, ...added], { videoUrls: videos.map(({ url }) => url), titles })
      const path = `/posts/${post.id}`
      return {
        confirm: {
          title: '動画に曲を付ける',
          rows: [
            { label: '活動報告', value: post.title },
            { label: '付ける曲', value: added.map((song) => songText(song, videos)).join('\n') },
          ],
          warnings: post.status === 'published' ? ['新しく付いた曲を弾いた人に、お知らせが届きます'] : [],
        },
        run: async () => {
          const saved = await savePostSongs(ctx.actor, post.id, { songs, base })
          ctx.defer('post.songs.notify', () => notifySongsAdded(ctx.actor.id, post.id, saved.added, ctx.now))
          ctx.defer('post.thumbnails', async () => void (await syncPostThumbnails(post.id)))
          return { result: { ok: true, path }, done: { label: `「${post.title}」の動画に曲を${added.length}つ付けました`, href: path } }
        },
      }
    },
  },
]
