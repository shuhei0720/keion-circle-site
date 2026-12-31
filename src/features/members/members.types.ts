// メンバーの型。ほかの機能が「誰か」を表示するときもこの型を使う。

/** 画面に出してよい、人の最小限の情報（メールアドレスを含めない） */
export type PersonRef = {
  id: string
  name: string | null
  avatarUrl: string | null
}

/** Prisma で PersonRef を取るときの select */
export const PERSON_SELECT = { id: true, name: true, avatarUrl: true } as const

export function displayName(person: { name: string | null } | null | undefined): string {
  return person?.name?.trim() || '名前未設定'
}

/** この端末の通知を設定するのに要るもの。endpoints は、本人が通知を入れている端末 */
export type PushSetup = { publicKey: string; endpoints: string[] }

export type MemberProfile = PersonRef & {
  bio: string | null
  instruments: string[]
  role: string
  createdAt: Date
}

/** 管理画面用。メールアドレスを含むので、サイト管理者にだけ渡す */
export type MemberAdminRow = MemberProfile & {
  email: string | null
  emailNotifications: boolean
  emailVerified: boolean
  hasPassword: boolean
  /** 書いた活動報告の件数（削除すると、操作した管理者へ引き継がれる） */
  postCount: number
}

/** プロフィールで選べる楽器 */
export const INSTRUMENT_CHOICES = [
  'ボーカル', 'エレキギター', 'アコースティックギター', 'ベース', 'ドラム', 'キーボード', 'ピアノ', 'シンセサイザー',
  'バイオリン', 'サックス', 'トランペット', 'フルート', 'パーカッション', 'ウクレレ', 'DJ', 'その他',
] as const

/** 一覧に無い楽器。選ぶと、楽器の名前を書ける（書いた名前を、「その他」の代わりに保存する） */
export const OTHER_CHOICE = 'その他'

/** プロフィールで選べる楽器か（「その他」に書いた楽器の名前は、当てはまらない） */
export const isInstrumentChoice = (name: string): boolean => (INSTRUMENT_CHOICES as readonly string[]).includes(name)

/** User.instruments（JSON 文字列）を読む。壊れていても空の一覧にする */
export function parseInstruments(json: string | null | undefined): string[] {
  if (!json) return []
  try {
    const raw: unknown = JSON.parse(json)
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : []
  } catch {
    return []
  }
}

const JAPANESE = '[\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}ー]'
const SPACE_IN_NAME = new RegExp(`(${JAPANESE})\\s+(?=${JAPANESE})`, 'gu')

/** 姓と名の間をつめる（「佐藤 健」→「佐藤健」）。人を横に並べる所で使う。ローマ字の名前の空きは残す */
export const tightName = (name: string): string => name.trim().replace(SPACE_IN_NAME, '$1').replace(/\s+/g, ' ')
