// 管理者がまとめて代わりに入れた出欠の、結果の知らせ（純粋関数）。
import { displayName, type PersonRef } from '@/features/members/members.types'

export type ProxyResult = {
  saved: PersonRef[]
  /** 画面を開いたあとに、本人が答えを変えていた人。上書きしていない */
  skipped: PersonRef[]
  /** 画面を開いたあとに、いなくなった人の数 */
  gone: number
}

export function proxyResultText({ saved, skipped, gone }: ProxyResult): string {
  return [
    saved.length > 0 && `${saved.length}人の出欠を保存しました。`,
    skipped.length > 0 && `${skipped.map(displayName).join('、')} さんは回答が変わっていたので、変えていません。`,
    gone > 0 && `${gone}人は退会していました。`,
  ]
    .filter(Boolean)
    .join('')
}
