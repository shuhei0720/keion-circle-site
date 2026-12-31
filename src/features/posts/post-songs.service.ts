// 活動報告の動画に曲を付ける・担当した曲の動画を集めるユースケース。
import { assertAdmin } from '@/lib/authorize'
import { UpdatedSinceOpenedError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import type { Actor } from '@/lib/session'
import { hasPassed, instantToWallClock } from '@/lib/wallclock'
import { listVideoInfos } from '@/features/media/media.service'
import { isSameSong } from '@/features/schedule/event-songs.logic'
import { getSongsForReport, listOwnSongs } from '@/features/schedule/event-songs.service'
import { getSchedule } from '@/features/schedule/schedule.service'
import { attachedSongs, mediaUrls, parseVideoSongs, postVideos, reportFirst, sortVideoSongs } from './post-songs.logic'
import { findEventReports, findPostSongs, findPublishedSongs, findVideoTitles, renamePostSongs, replacePostSongs, type StoredSong } from './post-songs.repository'
import type { Performance, PlayableVideo, SongChoices, VideoSong } from './post-songs.types'
import { getPost } from './posts.service'
import type { PostDetail } from './posts.types'

const toVideoSong = ({ videoUrl, title, start }: VideoSong): VideoSong => ({ videoUrl, title, start })

/** 報告の動画に付いた曲。post は getPost で読んだもの（見てよいかは、そちらで確かめてある） */
export async function listPostSongs(post: PostDetail): Promise<VideoSong[]> {
  return sortVideoSongs(attachedSongs(await findPostSongs(post.id), post), mediaUrls(post)).map(toVideoSong)
}

/** 報告の動画を、画面に出す順に並べる */
export async function listPostVideos(post: PostDetail): Promise<PlayableVideo[]> {
  return postVideos(post, await listVideoInfos(post.videoUrls))
}

/** この報告の動画に付けられる曲（管理者）。課題曲のあるライブが無ければ null（付いている曲は、直す・外すことだけができる） */
export async function getSongChoices(actor: Actor, post: PostDetail): Promise<SongChoices | null> {
  assertAdmin(actor)
  const { source } = post
  const day = source?.kind === 'activity' ? (await getSchedule(actor, source.kind, source.id)).date : null
  const event = await getSongsForReport(source?.kind === 'event' ? source.id : null, day ?? instantToWallClock(post.createdAt))
  if (!event) return null
  return { eventId: event.id, eventTitle: event.title, eventDate: event.date, titles: [...new Set(event.songs.flatMap(({ title }) => (title ? [title] : [])))] }
}

/**
 * 報告の動画に付いた曲を、まとめて保存する（管理者）
 * @param base 画面を開いたときに付いていた曲。そのあとに変わっていたら、保存しない
 * @returns added: 新しく付いた曲名（この報告に、まだ付いていなかったもの）
 */
export async function savePostSongs(actor: Actor, postId: string, { songs, base }: { songs: unknown; base: unknown }): Promise<{ added: string[] }> {
  assertAdmin(actor)
  const post = await getPost(actor, postId)
  const [stored, choices] = [await findPostSongs(postId), await getSongChoices(actor, post)]
  const titles = [...(choices?.titles ?? []), ...stored.map(({ title }) => title)]
  const next = parseVideoSongs(songs, { videoUrls: mediaUrls(post), titles })
  // いま付いている曲は、もとのライブのまま残す（報告のもとの予定が変わっていても、ライブが消えていても）
  const eventOf = (title: string) => (stored.find((song) => song.title === title) ?? choices)?.eventId ?? null
  const isExpected = (current: StoredSong[]) => JSON.stringify(sortVideoSongs(attachedSongs(current, post), mediaUrls(post)).map(toVideoSong)) === JSON.stringify(base)
  if (!(await replacePostSongs(postId, next.map((song) => ({ ...song, eventId: eventOf(song.title) })), isExpected))) throw new UpdatedSinceOpenedError('報告の曲')
  const added = [...new Set(next.map(({ title }) => title))].filter((title) => !attachedSongs(stored, post).some((song) => song.title === title))
  log.info('post.songs', { userId: actor.id, postId, songs: next.length, added: added.length })
  return { added }
}

/** ライブの、動画に付いた曲名（下書きの報告も含む） */
export const listVideoTitles = (eventId: string): Promise<string[]> => findVideoTitles(eventId)

/** ライブの課題曲の題名を直したとき、動画に付いた曲の題名も直す（管理者。updateScheduleAsAdmin のあとに呼ぶ） */
export async function renameVideoSongs(actor: Actor, eventId: string, renamed: { from: string; to: string }[]): Promise<void> {
  assertAdmin(actor)
  await renamePostSongs(eventId, renamed)
}

/** ある人の演奏。担当した曲と、その動画と写真を、新しいライブから並べる。これからのライブは、練習の動画があるときだけ出す */
export async function listPerformances(name: string | null, now: Date): Promise<Performance[]> {
  const own = await listOwnSongs(name)
  const eventIds = own.map(({ event }) => event.id)
  const [songs, reports] = [await findPublishedSongs(eventIds), await findEventReports(eventIds)]
  const shown = songs.flatMap((song) => attachedSongs([song], song.post))
  const infos = await listVideoInfos([...new Set(shown.flatMap(({ post }) => post.videoUrls))])
  return own
    .map(({ event, songs: played }) => {
      const rows = shown.flatMap(({ eventId, title, ...row }) => {
        const song = eventId === event.id && played.find((one) => isSameSong(title, one.title))
        return song ? [{ ...row, song }] : []
      })
      const report = reports.find(({ eventId }) => eventId === event.id) ?? null
      const posts = reportFirst([...new Map(rows.map(({ post }) => [post.id, post])).values()], report?.id ?? null)
      return {
        event,
        videos: posts.flatMap(({ id, title, ...media }) =>
          postVideos(media, infos.filter(({ url }) => media.videoUrls.includes(url))).flatMap((video) => {
            const inVideo = rows.filter(({ post, videoUrl }) => post.id === id && videoUrl === video.url).map(({ song, start }) => ({ ...song, start }))
            return inVideo.length > 0 ? [{ video, songs: inVideo, post: { id, title } }] : []
          })
        ),
        others: played.filter((one) => !rows.some(({ song }) => song === one)),
        report,
      }
    })
    .filter(({ event, videos }) => hasPassed(event.date, now) || videos.length > 0)
}
