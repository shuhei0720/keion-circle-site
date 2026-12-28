// 活動報告の公開と、動画に曲が付いたことの知らせ。
import { sendNotice, type Recipient } from '@/lib/notifications'
import { claimOnce, rateLimitKey } from '@/lib/rate-limit'
import { listActiveMembers, listNotificationRecipients } from '@/features/members/members.service'
import { playerMatcher } from '@/features/schedule/event-songs.logic'
import { listPlayers } from '@/features/schedule/event-songs.service'
import { excerpt } from './post-digest'
import { attachedSongs } from './post-songs.logic'
import { findPostSongs } from './post-songs.repository'
import { findPostDetail } from './posts.repository'
import type { PostDetail } from './posts.types'

/** 同じ報告の同じ曲を、もう一度知らせない（曲を外して付け直したとき。1週間は覚えている） */
const claimSong = (postId: string, title: string, now: Date) => claimOnce(rateLimitKey('post-song-notice', postId, title), now)

/**
 * 弾いた曲を、本文の1行目に書く。弾いていない人は、そのまま返す
 * @param titles 知らせる曲。省略すると、付いている曲の全部
 */
async function withPlayedSongs(people: Recipient[], post: PostDetail, now: Date, titles?: string[]): Promise<Recipient[]> {
  const attached = attachedSongs(await findPostSongs(post.id), post).filter(({ title }) => !titles || titles.includes(title))
  if (attached.length === 0) return people
  // 知らせた印を付ける前に読む。あとで失敗すると、印だけが残って、二度と知らせない
  const names = (await listActiveMembers()).map(({ name }) => name)
  const isPlayer = playerMatcher(names)
  const played: Awaited<ReturnType<typeof listPlayers>> = []
  for (const song of await listPlayers([...new Map(attached.map((one) => [one.title, one])).values()])) {
    const known = song.players.some((player) => names.some((name) => isPlayer(player, name)))
    if (known && (await claimSong(post.id, song.title, now))) played.push(song)
  }
  if (played.length === 0) return people
  return people.map((person) => {
    const own = played.filter(({ players }) => players.some((player) => isPlayer(player, person.name)))
    return own.length > 0 ? { ...person, lines: [`弾いた曲の動画: ${own.map(({ title }) => `「${title}」`).join('')}`] } : person
  })
}

/** 公開したことを知らせる。公開した本人には送らない */
export async function notifyPostPublished(actorId: string, postId: string, now: Date): Promise<void> {
  const post = await findPostDetail(postId, null)
  if (!post || post.status !== 'published') return
  const summary = excerpt(post.content, 150)
  await sendNotice(await withPlayedSongs(await listNotificationRecipients(actorId), post, now), {
    subject: `【BOLD軽音】活動報告「${post.title}」`,
    lines: ['活動報告を公開しました。', ...(summary ? [summary] : [])],
    linkLabel: '活動報告を読む',
    path: `/posts/${post.id}`,
  })
}

/** 新しく曲が付いたことを、弾いた人だけに知らせる。付けた本人には送らない。下書きの間は送らない（公開したときに知らせる） */
export async function notifySongsAdded(actorId: string, postId: string, titles: string[], now: Date): Promise<void> {
  const post = titles.length > 0 ? await findPostDetail(postId, null) : null
  if (!post || post.status !== 'published') return
  const players = (await withPlayedSongs(await listNotificationRecipients(actorId), post, now, titles)).filter(({ lines }) => lines)
  await sendNotice(players, {
    subject: '【BOLD軽音】弾いた曲の動画が上がりました',
    lines: [`活動報告「${post.title}」`],
    linkLabel: '動画を見る',
    path: `/posts/${post.id}`,
  })
}
