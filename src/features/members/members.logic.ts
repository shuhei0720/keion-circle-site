// メンバーまわりの純粋関数。
import { ValidationError } from '@/lib/errors'
import { oneLine } from '@/lib/text'
import { INSTRUMENT_CHOICES } from './members.types'

export const NAME_MAX = 40
export const BIO_MAX = 1000

export type ProfileInput = { name: string; bio: string | null; instruments: string[]; emailNotifications: boolean }

/** プロフィールの入力を確かめて、保存する形にする */
export function parseProfileInput(raw: { name: unknown; bio: unknown; instruments: unknown; emailNotifications: unknown }): ProfileInput {
  const name = typeof raw.name === 'string' ? oneLine(raw.name) : ''
  if (!name) throw new ValidationError('名前を入力してください')
  if (name.length > NAME_MAX) throw new ValidationError(`名前は${NAME_MAX}文字以内で入力してください`)
  const bio = typeof raw.bio === 'string' ? raw.bio.trim() : ''
  if (bio.length > BIO_MAX) throw new ValidationError(`自己紹介は${BIO_MAX}文字以内で入力してください`)
  const chosen = new Set(Array.isArray(raw.instruments) ? raw.instruments.filter((v): v is string => typeof v === 'string') : [])
  // 選択肢にあるものだけを、選択肢の並び順で保存する
  const instruments = INSTRUMENT_CHOICES.filter((choice) => chosen.has(choice))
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
