// 「いま写真を選んでいる」という印（このタブの中だけ）。
// 選んでいる間に、端末がメモリを空けるためにページを捨てて読み込み直すことがある。選んだものは届かないので、戻ったときに気づけるようにする。

const key = (noun: string) => `bold-picking:${noun}`

export function markPicking(noun: string): void {
  try {
    sessionStorage.setItem(key(noun), '1')
  } catch {
    // 保存できない設定のブラウザでは、読み込み直されたことを知らせられないだけ
  }
}

/** 印を消す。@returns 付いていたか */
export function clearPicking(noun: string): boolean {
  try {
    const marked = sessionStorage.getItem(key(noun)) !== null
    sessionStorage.removeItem(key(noun))
    return marked
  } catch {
    return false
  }
}
