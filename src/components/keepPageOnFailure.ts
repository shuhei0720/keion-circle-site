import { unstable_isUnrecognizedActionError, unstable_rethrow } from 'next/navigation'
import { tell } from './ask'

/** 返事だけが届かず、サーバーでは済んでいることもある。2回すると困る操作（公開・削除など）では、これを出す */
export const UNSURE = '通信が切れて、最後まで済んだか分かりません。済んでいないか確かめてから、もう一度押してください（書きかけの内容があれば、先にコピーしてください）。'

/**
 * 送った操作の返事が届かなかったときに、画面に出す文。通信のせいではない失敗は、そのまま投げ直す
 * @param message 通信が切れていたときの文
 */
export function lostResponseMessage(err: unknown, message = UNSURE): string {
  // ログイン画面へ送るなど、Next.js が例外の形で伝えてくるものは、そのまま通す
  unstable_rethrow(err)
  // サーバーの中での失敗（digest は連絡用の番号）は、通信のせいではないので、いつものエラー画面に出す
  if (err instanceof Error && 'digest' in err) throw err
  // 開いたままの間にサイトが新しくなった画面では、何度押しても送れない
  if (unstable_isUnrecognizedActionError(err)) return 'サイトが新しくなりました。ページを読み込み直してから、やり直してください（書きかけの内容は、先にコピーしてください）。'
  return message
}

/**
 * ボタン1つの操作を送る。返事が届かなかったときは、エラー画面にせずに知らせる
 * （エラー画面に変わると、同じページで書きかけの文章も消えてしまう）。先に見せた結果は、useOptimistic が元に戻す
 * @param message 通信が切れていたときの文。はじめの文は、何度押しても同じ結果になる操作（いいね・出欠）のもの
 */
export async function keepPageOnFailure(run: () => Promise<void>, message = '保存できませんでした。通信状態を確認してやり直してください。'): Promise<void> {
  try {
    await run()
  } catch (err) {
    void tell(lostResponseMessage(err, message))
  }
}
