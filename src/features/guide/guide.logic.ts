// 使い方の動画の、手順と時刻の対応（純粋関数）。

export type Clip = {
  /** 中身から作った印。撮り直すと変わる */
  version: string
  /** 長さ（秒） */
  seconds: number
  /** 動画に出てくる手順。step は手順の番号（1から）、at は始まる時刻（秒）。1つ目は 0 */
  steps: { step: number; at: number }[]
}

/** その時刻にやっている手順の番号 */
export const stepAt = ({ steps }: Clip, time: number): number => (steps.findLast(({ at }) => at <= time) ?? steps[0]).step

export const clipUrl = (name: string, { version }: Clip, extension: 'mp4' | 'webm' | 'webp'): string => `/guide-clips/${name}.${extension}?v=${version}`
