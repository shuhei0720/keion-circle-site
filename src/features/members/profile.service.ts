// マイページの、名前・楽器・自己紹介の保存。
import { log } from '@/lib/logging/logger'
import type { Actor } from '@/lib/session'
import { playerMatcher } from '@/features/schedule/event-songs.logic'
import { renameOwnEventParts } from '@/features/schedule/event-songs.service'
import { renameOwnSongParts } from '@/features/songs/songs.service'
import { parseProfileInput } from './members.logic'
import { updateOwnProfile } from './members.repository'
import { listActiveMembers } from './members.service'

/**
 * 自分のプロフィールを保存する。名前を変えたら、名前で持っている担当（docs/adr/0008-song-parts-by-name.md）も新しい名前にする。
 * 変えるのは、これからのライブの担当と、本人が曲の投票に入れた担当だけ。終わったライブは、管理者がライブの編集画面で直す。
 * 前の名前か新しい名前が、ほかのメンバーの担当にも読めるときは、だれの担当か分からなくなるので変えない
 */
export async function saveOwnProfile(actor: Actor, raw: Parameters<typeof parseProfileInput>[0], now: Date): Promise<void> {
  const profile = parseProfileInput(raw)
  const others = (await listActiveMembers()).filter(({ id }) => id !== actor.id)
  const meansOther = (name: string) => others.some((other) => playerMatcher([other.name])(name, other.name))
  const renamed = await updateOwnProfile(actor.id, profile, async (tx, previousName) => {
    const from = previousName?.trim()
    if (!from || from === profile.name || meansOther(from) || meansOther(profile.name)) return null
    return { events: await renameOwnEventParts(tx, from, profile.name, now), songPolls: await renameOwnSongParts(actor, tx, from, profile.name) }
  })
  if (renamed) log.info('members.renameParts', { userId: actor.id, ...renamed })
}
