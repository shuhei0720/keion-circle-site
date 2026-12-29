// いつもの店のユースケース。サイトに1つの一覧で、ログインした人ならだれでも足し引きできる。
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import type { Actor } from '@/lib/session'
import { MAX_USUAL, findStudio } from './studios.logic'
import { addUsual, findUsualIds, removeUsual } from './studios.repository'
import type { Studio } from './studios.types'

/** 一覧から外した店（閉店など）は飛ばす。2人が同時に足して上限を超えていても、先に足した分だけを出す（並ぶ数だけ予約サイトを読む） */
export async function listUsualStudios(): Promise<Studio[]> {
  return (await findUsualIds()).map(findStudio).filter((studio) => studio !== null).slice(0, MAX_USUAL)
}

export async function setUsualStudio(actor: Actor, studioId: string, usual: boolean): Promise<void> {
  if (!findStudio(studioId)) throw new ValidationError('この店は探せる一覧にありません。ページを読み込み直してください。')
  if (!usual) await removeUsual(studioId)
  else {
    const ids = (await listUsualStudios()).map(({ id }) => id)
    if (ids.includes(studioId)) return
    if (ids.length >= MAX_USUAL) throw new ValidationError(`上に出せるのは${MAX_USUAL}店までです。先に、出さない店を探して印を外してください。`)
    await addUsual(studioId)
  }
  log.info('studio.usual', { userId: actor.id, studioId, usual })
}
