// 写真を、端末の中で扱いやすい大きさに縮める（ブラウザ専用）。
import { fitWithin } from '../media.logic'
import { UploadError } from './upload-api'

/** 縮めたあとの長辺（px）。スマホで全画面表示しても十分な大きさ */
const PHOTO_MAX_EDGE = 2048
const JPEG_QUALITY = 0.85

type Decoded = { source: CanvasImageSource; width: number; height: number; release: () => void }

/** 写真を読む。撮影時の向きは反映する */
async function decode(file: File): Promise<Decoded> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() }
  } catch {
    // 古い Safari は、向きの指定（from-image）を知らずに失敗することがある。<img> は、指定しなくても向きを直して読む
    const image = new Image()
    image.src = URL.createObjectURL(file)
    const release = () => URL.revokeObjectURL(image.src)
    try {
      await image.decode()
    } catch {
      release()
      throw new UploadError('この写真は読み込めませんでした。JPEG か PNG を選んでください。')
    }
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release }
  }
}

/**
 * 写真を長辺 2048px までの JPEG にする。撮影時の向きを反映する。
 * 小さい写真も作り直す（元のファイルには、撮影した場所が入っていることがある。保存先の写真は、URL を知っていればだれでも開ける）。
 * 端末が読めない形式のときは、元のファイルを送らずに例外を投げる。
 */
export async function resizePhoto(file: File, maxEdge = PHOTO_MAX_EDGE): Promise<Blob> {
  const photo = await decode(file)
  try {
    const size = fitWithin(photo.width, photo.height, maxEdge)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) throw new UploadError('この端末では写真を処理できませんでした。')
    // 透明な部分は白にする（JPEG は透明を持てないため）
    context.fillStyle = '#fff'
    context.fillRect(0, 0, size.width, size.height)
    context.drawImage(photo.source, 0, 0, size.width, size.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
    if (!blob) throw new UploadError('この端末では写真を処理できませんでした。')
    return blob
  } finally {
    photo.release()
  }
}
