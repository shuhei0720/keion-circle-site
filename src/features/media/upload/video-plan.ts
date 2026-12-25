// 動画を「どう変換して送るか」を決める純粋関数。

/** 変換後の短辺の上限（720p） */
export const TARGET_SHORT_SIDE = 720
/** これを超えるビットレートの動画は、再生が重いので変換する */
export const MAX_PASS_THROUGH_BITRATE = 3_500_000
/** 変換後の映像ビットレート。長い動画は容量を抑えるために下げる */
export const BITRATE_NORMAL = 2_500_000
export const BITRATE_LONG = 1_800_000
/** 「長い動画」とみなす長さ（秒） */
export const LONG_VIDEO_SECONDS = 20 * 60
/** 変換後のコマ数の上限 */
export const MAX_FRAME_RATE = 30

export type SourceVideo = {
  /** 映像の方式（`avc` = H.264） */
  codec: string | null
  /** 表示上の幅と高さ（回転を反映したもの） */
  width: number
  height: number
  /** 回転の指定（度） */
  rotation: number
  /** 長さ（秒） */
  duration: number
  /** 映像の平均ビットレート（bps） */
  bitrate: number
  /** 1秒あたりのコマ数 */
  frameRate: number
}

export type VideoPlan = {
  /** 映像を作り直すか（false なら中身はそのままで、再生しやすい並びに詰め替えるだけ） */
  reencode: boolean
  width: number
  height: number
  bitrate: number
  /** コマ数を落とす場合の値。そのままなら null */
  frameRate: number | null
}

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2)

/** 短辺が 720 を超えるときだけ、縦横比を保って縮める（幅・高さは偶数にする） */
export function targetSize(width: number, height: number): { width: number; height: number } {
  const short = Math.min(width, height)
  if (short <= TARGET_SHORT_SIDE) return { width: even(width), height: even(height) }
  const scale = TARGET_SHORT_SIDE / short
  return { width: even(width * scale), height: even(height * scale) }
}

export function planVideo(source: SourceVideo): VideoPlan {
  const size = targetSize(source.width, source.height)
  const resize = Math.min(source.width, source.height) > TARGET_SHORT_SIDE
  const tooFast = source.frameRate > MAX_FRAME_RATE + 1
  const reencode = source.codec !== 'avc' || resize || source.rotation !== 0 || tooFast || source.bitrate > MAX_PASS_THROUGH_BITRATE
  return {
    reencode,
    width: size.width,
    height: size.height,
    bitrate: source.duration >= LONG_VIDEO_SECONDS ? BITRATE_LONG : BITRATE_NORMAL,
    frameRate: tooFast ? MAX_FRAME_RATE : null,
  }
}

/**
 * 変換すると、音の無い動画になってしまうか。
 * iPhone 16 以降の動画には、標準の音声（AAC）とは別に「空間オーディオ」（apac）が入っている。ブラウザでは読めずに外れるが、
 * 標準の音声が残るので変換してよい。
 */
export function losesAudio(kept: { type: string }[], discarded: { type: string }[]): boolean {
  const isAudio = (track: { type: string }) => track.type === 'audio'
  return discarded.some(isAudio) && !kept.some(isAudio)
}

/** 全体の進み具合（0〜1）。変換の進みと送信の進みの、遅いほうに合わせる */
export function overallRatio(convertRatio: number, sentBytes: number, producedBytes: number, finished: boolean): number {
  const clamp = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0))
  const sendRatio = producedBytes > 0 ? clamp(sentBytes / producedBytes) : 0
  if (finished) return sendRatio
  // 変換中は、まだ作られていない分があるので、変換の進みを上限にする
  return clamp(convertRatio) * (0.5 + 0.5 * sendRatio)
}
