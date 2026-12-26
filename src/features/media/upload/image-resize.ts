// 写真を、端末の中で扱いやすい大きさに縮める（ブラウザ専用）。
import { fitWithin } from '../media.logic'
import { UploadError } from './upload-api'

/** 縮めたあとの長辺（px）。スマホで全画面表示しても十分な大きさ */
const PHOTO_MAX_EDGE = 2048
const JPEG_QUALITY = 0.85
/** そのまま送ってよい大きさ（縮小に失敗したときの保険） */
const PASS_THROUGH_BYTES = 4 * 1024 * 1024

type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void }

/** 写真を開く。createImageBitmap で開けない端末・写真があるので、だめなら画面に出すときと同じ方法（<img>）で開く */
async function decodePhoto(file: File): Promise<Decoded> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
  } catch {
    const url = URL.createObjectURL(file)
    const close = () => URL.revokeObjectURL(url)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      return { source: image, width: image.naturalWidth, height: image.naturalHeight, close }
    } catch (err) {
      close()
      throw err
    }
  }
}

/**
 * 写真を長辺 2048px の JPEG にする。撮影時の向きを反映する。
 * 端末が読めない形式で、縮小できないときは例外を投げる。
 */
export async function resizePhoto(file: File, maxEdge = PHOTO_MAX_EDGE): Promise<Blob> {
  let photo: Decoded
  try {
    photo = await decodePhoto(file)
  } catch {
    if (file.size <= PASS_THROUGH_BYTES && /^image\/(jpeg|png|webp|gif)$/.test(file.type)) return file
    throw new UploadError('この写真は読み込めませんでした。JPEG か PNG を選んでください。')
  }
  try {
    const size = fitWithin(photo.width, photo.height, maxEdge)
    // もともと小さい JPEG は、そのまま送る（作り直すと画質が落ちるだけなので）
    if (size.width === photo.width && file.type === 'image/jpeg' && file.size <= PASS_THROUGH_BYTES) return file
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
    photo.close()
  }
}
