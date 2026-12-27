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

/** 再生中の動画の、外からの操作（動画に付けた曲で使う） */
export type VideoHandle = {
  /** いまの再生位置（秒）。まだ再生していなければ 0 */
  now: () => number
  /** この位置（秒）から再生する */
  playFrom: (seconds: number) => void
}

/** 軽くしたほうがよい、保存済みの動画 */
export type HeavyVideo = {
  url: string
  /** 大きさ（バイト）。調べられなければ null */
  bytes: number | null
}

/** 保存先にある動画の本体。少しずつ読む */
export type StoredVideo = {
  url: string
  size: number
  type: string
  /** start から end の手前までを読む */
  read: (start: number, end: number) => Promise<Uint8Array<ArrayBuffer>>
}
