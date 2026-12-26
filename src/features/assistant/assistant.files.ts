// 会話の中で選んだ写真と動画。画面が一覧を預かり、AI には「写真1」のような名前だけを渡す（中身・ファイル名・URL は渡さない）。
import { ValidationError } from '@/lib/errors'
import type { ChatFile } from './assistant.types'

const LABELS = { photo: '写真', video: '動画' } as const
/** 1つの会話で選べる数。活動報告1件に付けられる数（写真60枚・動画20本）より多めにする */
export const MAX_FILES = 200

const BROKEN = '選んだ写真・動画を読み取れませんでした。「新しい会話」からやり直してください。'

/** 画面から届いた一覧を確かめる。保存先の URL かどうかは、保存するときに各機能が確かめる */
export function parseFiles(raw: unknown): ChatFile[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new ValidationError(BROKEN)
  if (raw.length > MAX_FILES) throw new ValidationError(`1つの会話で選べるのは${MAX_FILES}個までです。「新しい会話」からやり直してください。`)
  return raw.map((file: unknown) => {
    const { kind, url } = (typeof file === 'object' && file !== null ? file : {}) as Record<string, unknown>
    if ((kind !== 'photo' && kind !== 'video') || typeof url !== 'string' || !url || url.length > 500) throw new ValidationError(BROKEN)
    return { kind, url }
  })
}

/** 一覧の中での名前。種類ごとに、選んだ順に数える */
export function fileLabels(files: Pick<ChatFile, 'kind'>[]): string[] {
  const counts = { photo: 0, video: 0 }
  return files.map(({ kind }) => `${LABELS[kind]}${++counts[kind]}`)
}

/** 名前の並びを短くまとめる（例: 写真1〜写真12、動画1） */
function summarize(labels: string[]): string {
  return Object.values(LABELS)
    .flatMap((prefix) => {
      const own = labels.filter((label) => label.startsWith(prefix))
      return own.length > 2 ? [`${own[0]}〜${own.at(-1)}`] : own
    })
    .join('、')
}

/** 頼みごとに添えて AI に渡す文。added は、今回の頼みで新しく選んだ数（一覧の末尾の分） */
export function buildFilesNote(files: ChatFile[], added: number): string {
  return `<files>利用者がいま選んだもの: ${summarize(fileLabels(files).slice(files.length - added))}</files>`
}

/** AI が挙げた名前（「写真1」「写真1〜写真12」）を、URL に直す */
export function pickFiles(files: ChatFile[], kind: ChatFile['kind'], names: string[]): string[] {
  const own = files.filter((file) => file.kind === kind)
  const shape = new RegExp(`^${LABELS[kind]}(\\d{1,3})(?:[〜~～-](?:${LABELS[kind]})?(\\d{1,3}))?$`)
  const urls = names.flatMap((name) => {
    const match = shape.exec(name.trim())
    const from = Number(match?.[1])
    const to = Number(match?.[2] ?? from)
    if (!match || from < 1 || to < from || to > own.length) {
      throw new ValidationError(own.length === 0 ? `${LABELS[kind]}はまだ選ばれていません。入力欄の下のボタンから選ぶように、利用者に頼んでください` : `「${name}」はありません。選ばれているのは${LABELS[kind]}1〜${LABELS[kind]}${own.length}です`)
    }
    return own.slice(from - 1, to).map((file) => file.url)
  })
  return [...new Set(urls)]
}
