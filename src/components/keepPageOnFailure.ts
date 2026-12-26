import { unstable_rethrow } from 'next/navigation'

/**
 * ボタン1つの操作を送る。通信が切れていて送れなかったときは、エラー画面にせずに知らせる
 * （エラー画面に変わると、同じページで書きかけの文章も消えてしまう）。先に見せた結果は、useOptimistic が元に戻す
 */
export async function keepPageOnFailure(run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (err) {
    // ログイン画面へ送るなど、Next.js が例外の形で伝えてくるものは、そのまま通す
    unstable_rethrow(err)
    window.alert('保存できませんでした。通信の状態を確かめて、もう一度押してください。')
  }
}
