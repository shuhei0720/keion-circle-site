// メンバーまわりの純粋関数。
import { ValidationError } from '@/lib/errors'
import { instrumentOfMark, instrumentText } from '@/lib/instruments'
import { oneLine } from '@/lib/text'
import { INSTRUMENT_CHOICES, OTHER_CHOICE, isInstrumentChoice } from './members.types'

export const NAME_MAX = 40
export const BIO_MAX = 1000
/** 「その他」に書く楽器の名前の長さと、書ける数 */
export const OWN_INSTRUMENT_MAX = 20
export const OWN_INSTRUMENTS_MAX = 5

export type ProfileInput = { name: string; bio: string | null; instruments: string[]; emailNotifications: boolean }

const NAME_TOO_LONG = `楽器の名前は${OWN_INSTRUMENT_MAX}文字以内で入力してください`

/** 半角カナ・全角の英字で書いても、同じ楽器は同じ名前にする */
function texts(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      const text = instrumentText(item)
      if (text === null) throw new ValidationError(NAME_TOO_LONG)
      return text
    })
    .filter(Boolean)
}

/**
 * 選んだ楽器と、「その他」に書いた楽器の名前を、保存する形にする。一覧の楽器は一覧の並び順、書いた楽器はそのうしろ。
 * 書いた楽器があれば、「その他」は保存しない（名前が代わりになる）
 */
function parseInstrumentNames(chosen: unknown, written: unknown): string[] {
  const picked = texts(chosen).map(instrumentOfMark)
  // 「その他」のチェックを外したら、欄に残っている名前は保存しない
  const typed = (picked.includes(OTHER_CHOICE) ? texts(written) : []).map(instrumentOfMark).filter((name) => name !== OTHER_CHOICE)
  const names = [...picked, ...typed]
  const own = [...new Set(names.filter((name) => !isInstrumentChoice(name)))]
  if (own.some((name) => name.length > OWN_INSTRUMENT_MAX)) throw new ValidationError(NAME_TOO_LONG)
  if (own.length > OWN_INSTRUMENTS_MAX) throw new ValidationError(`「${OTHER_CHOICE}」の楽器は${OWN_INSTRUMENTS_MAX}つまでです`)
  // 名前を書いたら、「その他」は保存しない（一覧の楽器の名前を書いたときも）
  const keepsOther = own.length === 0 && typed.length === 0
  const listed = INSTRUMENT_CHOICES.filter((choice) => names.includes(choice) && (choice !== OTHER_CHOICE || keepsOther))
  return [...listed, ...own]
}

/**
 * プロフィールの入力を確かめて、保存する形にする
 * @param raw.instruments 選んだ楽器。一覧に無い楽器の名前が入っていてもよい
 * @param raw.otherInstruments 「その他」の欄に書いた楽器の名前。「その他」を選んでいるときだけ使う
 */
export function parseProfileInput(raw: { name: unknown; bio: unknown; instruments: unknown; otherInstruments?: unknown; emailNotifications: unknown }): ProfileInput {
  const name = typeof raw.name === 'string' ? oneLine(raw.name) : ''
  if (!name) throw new ValidationError('名前を入力してください')
  if (name.length > NAME_MAX) throw new ValidationError(`名前は${NAME_MAX}文字以内で入力してください`)
  const bio = typeof raw.bio === 'string' ? raw.bio.trim() : ''
  if (bio.length > BIO_MAX) throw new ValidationError(`自己紹介は${BIO_MAX}文字以内で入力してください`)
  const instruments = parseInstrumentNames(raw.instruments, raw.otherInstruments)
  return { name, bio: bio || null, instruments, emailNotifications: raw.emailNotifications === true }
}

/**
 * 本人がアップロードしたアイコンの URL かどうか。
 * ほかの人のアイコンや外部の画像を、自分のアイコンとして登録させない。
 * @param imageBase 写真の保存先の公開 URL の先頭（src/lib/storage-urls.ts の imagePublicBase）
 */
export function isOwnAvatarUrl(url: unknown, userId: string, imageBase: string): url is string {
  if (typeof url !== 'string' || !imageBase) return false
  const prefix = `${imageBase}/avatars/${userId}_`
  if (!url.startsWith(prefix)) return false
  // jpeg は、以前のサイトが付けていた名前（いまは jpg で保存する）。差し替えたときに古いアイコンを消せるよう、通す
  return /^\d{10,}\.(jpg|jpeg|png|webp|gif)$/.test(url.slice(prefix.length))
}

/** 登録の画面の URL */
export const signUpUrl = (baseUrl: string) => `${baseUrl}/auth/signup`

/** 新しいメンバーを招待する文面 */
export function inviteText(baseUrl: string): string {
  return `BOLD 軽音のメンバーサイトです。日程調整・出欠・活動報告に使います。\n登録はこちら\n${signUpUrl(baseUrl)}`
}

/** 名簿の並び順: 管理者を先に、あとは登録の古い順 */
export function sortMembers<T extends { role: string; createdAt: Date }>(members: T[]): T[] {
  const rank = (role: string) => (role === 'site_admin' ? 0 : role === 'admin' ? 1 : 2)
  return [...members].sort((a, b) => rank(a.role) - rank(b.role) || a.createdAt.getTime() - b.createdAt.getTime())
}
