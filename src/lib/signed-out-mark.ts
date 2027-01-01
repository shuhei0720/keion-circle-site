// ログアウトした印を、端末（localStorage）に置く。フォームを開いたときの印から変わっていたら、そのあとにログアウトしている。
// タブごとの変数で覚えると、ほかのタブで開いたままのフォームが、ログアウトで消したものを書き戻す

const KEY = 'bold-signed-out'

/** いまの印。保存できない設定のブラウザでは例外になるので、呼ぶ側の try の中で使う */
export const readSignedOutMark = (): string | null => localStorage.getItem(KEY)

/** ログアウトするたびに、印を変える */
export function leaveSignedOutMark(now: number): void {
  try {
    localStorage.setItem(KEY, String(now))
  } catch {
    // 保存できない設定のブラウザでは、書き戻すものも無い
  }
}
