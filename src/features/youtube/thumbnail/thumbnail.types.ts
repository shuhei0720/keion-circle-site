// YouTube の動画に付けるサムネの型と大きさ。

/** できあがりの大きさ（px）。上に写真、下に題名の帯を置く */
export const THUMBNAIL = { width: 1920, height: 1080, photoHeight: 810 } as const

/** 写真の横と縦の比 */
export const PHOTO_RATIO = THUMBNAIL.width / THUMBNAIL.photoHeight

/** 縮めたコマ。1点につき、赤・緑・青・透明度の4つ */
export type FramePixels = { data: ArrayLike<number>; width: number; height: number }

/** コマの中で使う所。全体を 1 とした位置と大きさ */
export type Crop = { x: number; y: number; width: number; height: number }

/** 帯の文字。sub は上の小さい行、main は大きい題名 */
export type ThumbnailText = { main: string; sub: string }

/** 動画1本の、サムネ用の写真。photoUrls は良い順 */
export type VideoPhotos = {
  id: string
  photoUrls: string[]
  /** ずっとピンぼけの動画か */
  photoBlurred: boolean
  /** 選び直した写真。選び直していなければ null */
  photoUrl: string | null
}
