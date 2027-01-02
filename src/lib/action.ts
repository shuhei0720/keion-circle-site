// Server Action の共通処理（サーバー専用。画面側のコンポーネントから import しない）。
import { revalidatePath } from 'next/cache'
import { unstable_rethrow } from 'next/navigation'
import { AppError, OutdatedScreenError } from '@/lib/errors'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'

/**
 * Server Action の catch で呼ぶ。
 * 利用者に見せてよいエラー（AppError）は文面を返し、それ以外は記録して決まった文面を返す。
 * 画面が古かったために断ったとき（OutdatedScreenError）は、画面も新しくする。
 */
export function actionError(name: string, err: unknown): FormState {
  // redirect() / notFound() は例外で実現されているので、そのまま通す
  unstable_rethrow(err)
  if (err instanceof OutdatedScreenError) refreshSite()
  if (err instanceof AppError) return { error: err.message }
  log.error(name, err)
  return { error: 'エラーが起きました。時間をおいてやり直してください。' }
}

/** 更新のあと、どの画面にも新しい内容が出るようにする（サイドバーにも一覧が出ているため全体を対象にする。docs/adr/0020-refresh-and-return.md） */
export function refreshSite(): void {
  revalidatePath('/', 'layout')
}

/**
 * ボタン1つの操作（結果をフォームに返さない Server Action）を実行する。
 * 古い画面からの操作（もう消された予定への出欠、決定済みの日程調整の中止など）は、
 * エラー画面にせず、画面を最新の状態に直す（いまの状態を見れば、できない理由が分かる）。
 * それ以外の失敗は、そのまま投げてエラー画面にする。
 */
export async function runButtonAction(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
  } catch (err) {
    unstable_rethrow(err)
    if (!(err instanceof AppError)) throw err
    log.warn(name, { reason: err.message })
  }
  refreshSite()
}

/** 入力欄の値。送る途中で改行が2文字（CRLF）になるので、入力したときと同じ1文字に戻す（文字数の上限を、画面と同じに数えるため） */
export function formText(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n') : ''
}

export function formTexts(formData: FormData, name: string): string[] {
  return formData.getAll(name).filter((value): value is string => typeof value === 'string')
}
