// 題名の帯の、音の波の形と動き。でたらめに見えるが、同じ番号の棒はいつも同じになる（サーバーとブラウザで形がずれない）。

/** 動きの1こま。at は一巡の中の時刻（0〜1）、level は高さ（1 = 止まっているときの高さ） */
export type WaveStep = { at: number; level: number }

/** 1本の棒の動き */
export type BarBeat = {
  steps: WaveStep[]
  /** 一巡する時間（ミリ秒） */
  duration: number
  /** 一巡のどこから始めるか（0〜1） */
  start: number
}

/** 上がり下がりの型。間の長さも高さも不ぞろいにする。最後は最初と同じ高さに戻す */
const PATTERNS: [at: number, level: number][][] = [
  [[0, 0.3], [0.11, 0.95], [0.24, 0.35], [0.36, 0.7], [0.5, 0.2], [0.63, 1], [0.77, 0.4], [0.88, 0.65], [1, 0.3]],
  [[0, 0.6], [0.13, 0.2], [0.27, 0.85], [0.4, 0.4], [0.52, 1], [0.66, 0.25], [0.8, 0.75], [0.91, 0.35], [1, 0.6]],
  [[0, 0.2], [0.14, 0.7], [0.25, 0.45], [0.39, 1], [0.54, 0.3], [0.68, 0.55], [0.79, 0.15], [0.9, 0.8], [1, 0.2]],
  [[0, 0.9], [0.12, 0.4], [0.26, 0.6], [0.41, 0.2], [0.53, 0.8], [0.67, 0.35], [0.78, 1], [0.89, 0.25], [1, 0.9]],
]

/** 番号ごとの、でたらめに見える 0〜1 の数 */
function scatter(index: number, salt: number): number {
  const value = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453
  return value - Math.floor(value)
}

/** 止まっているときの高さ（0〜1）。周期の違う波を重ねて、録音の画面のような不ぞろいにする */
export function barHeight(index: number): number {
  return 0.35 + 0.65 * Math.abs(0.5 * Math.sin(index * 0.9) + 0.32 * Math.sin(index * 0.37 + 1) + 0.18 * Math.sin(index * 2.3))
}

/** 型・速さ・始まりを、棒ごとに変える。隣と同じ動きが少しずれて続くと、横へ流れて見える */
export function barBeat(index: number): BarBeat {
  const pattern = PATTERNS[Math.floor(scatter(index, 1) * PATTERNS.length)]
  return { steps: pattern.map(([at, level]) => ({ at, level })), duration: 1500 + 900 * scatter(index, 2), start: scatter(index, 3) }
}
