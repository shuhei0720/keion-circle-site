// サイトに登録していない人の、日程調整への回答の決まり。
import { ValidationError } from '@/lib/errors'
import { evenWidth, oneLine } from '@/lib/text'
import type { AnswerValue, PollDetail, PollGuestRow } from './polls.types'

/** 1つの日程調整に、ログインせずに答えられる人数 */
export const MAX_GUESTS = 100
/** 同じ接続元から、1時間にログインせずに保存できる回数（スタジオの Wi-Fi などで、大勢が同じ接続元になることがある） */
export const GUEST_SAVES_PER_HOUR = 60

const MAX_NAME = 30

/** 回答用のページ。ログインしていなくても開ける */
export const answerPath = (shareKey: string) => `/answer/${shareKey}`

/** 同じ人の名前かを見比べる形。姓と名のあいだの空白、全角・半角の違い、画面に出ない文字（点字の空白 U+2800 も）を無視する */
export const nameKey = (name: string | null) => evenWidth(name ?? '').replace(/[\s\u2800\p{Default_Ignorable_Code_Point}]/gu, '')

export function parseGuestName(value: unknown): string {
  const name = oneLine(value)
  if (!nameKey(name)) throw new ValidationError('名前を入力してください')
  if (name.length > MAX_NAME) throw new ValidationError(`名前は${MAX_NAME}文字以内で入力してください`)
  return name
}

export type NamedMember = { id: string; name: string | null }

/** その名前のメンバー。同じ名前の人が2人以上いれば、どちらか決められないので null */
export function onlyMemberNamed<T extends NamedMember>(members: T[], name: string | null): T | null {
  const same = members.filter((member) => nameKey(name) !== '' && nameKey(member.name) === nameKey(name))
  return same.length === 1 ? same[0] : null
}

type Answers = { responses: { user: { id: string } }[]; guests: PollGuestRow[] }

/** ログインせずに答えた人のうち、メンバーの回答とみなすもの。同じ名前のメンバーが1人だけいて、その人がまだ答えていないとき */
export function guestsAsMembers<T extends NamedMember>(members: T[], poll: Answers): { member: T; guest: PollGuestRow }[] {
  const answered = new Set(poll.responses.map((r) => r.user.id))
  return poll.guests.flatMap((guest) => {
    const member = onlyMemberNamed(members, guest.name)
    return member && !answered.has(member.id) ? [{ member, guest }] : []
  })
}

/**
 * 予定に出す、登録していない人の回答。日程が決まったあとに、同じ名前で登録して出欠を答えた人は、2人に数えないように除く
 * @param attendees その予定に、出欠を答えたメンバー
 */
export function guestsStillUnregistered<T extends { name: string }>(guests: T[], members: NamedMember[], attendees: { user: { id: string } }[]): T[] {
  const answered = new Set(attendees.map(({ user }) => user.id))
  return guests.filter(({ name }) => !answered.has(onlyMemberNamed(members, name)?.id ?? ''))
}

type OwnAnswer = { answers: Record<string, AnswerValue>; comment: string | null; guest: PollGuestRow | null }

/** その人のいまの回答。ログインせずに自分の名前で答えていたら、それも本人の回答として返す（guest に元の行が入る） */
export function ownAnswer(poll: Pick<PollDetail, 'responses' | 'guests'>, members: NamedMember[], userId: string): OwnAnswer | null {
  const mine = poll.responses.find((response) => response.user.id === userId)
  if (mine) return { answers: mine.answers, comment: mine.comment, guest: null }
  const guest = guestsAsMembers(members, poll).find(({ member }) => member.id === userId)?.guest
  return guest ? { answers: guest.answers, comment: guest.comment, guest } : null
}

/** 日程を決める前に見せる注意。ログインせずに入力された回答のうち、メンバー本人の出欠になるもの */
export function earlyAnswerNote(members: NamedMember[], poll: Answers): string | null {
  const names = guestsAsMembers(members, poll).map(({ member }) => member.name)
  return names.length === 0 ? null : `ログインせずに入力された回答も、同じ名前のメンバーの出欠になります: ${names.join('、')}`
}
