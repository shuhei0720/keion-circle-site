// 写真・動画の型。

/** 保存した動画を表示するための情報 */
export type VideoInfo = {
  /** Post.videoUrls に入っている URL */
  url: string
  /** 実際に再生する URL（軽量版があればそちら） */
  playUrl: string
  /** 再生前に表示する静止画。無ければ null */
  posterUrl: string | null
  width: number | null
  height: number | null
  /** 長さ（秒） */
  duration: number | null
}

/** 軽くしたほうがよい、保存済みの動画 */
export type HeavyVideo = {
  url: string
  /** 大きさ（バイト）。調べられなければ null */
  bytes: number | null
}
