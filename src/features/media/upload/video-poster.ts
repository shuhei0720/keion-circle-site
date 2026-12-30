// 動画の静止画（再生前に見せる絵）と大きさを取り出す（ブラウザ専用）。
type VideoMeta = { width: number | null; height: number | null; duration: number | null; poster: string | null }

export const POSTER_WIDTH = 640

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export async function canvasToPoster(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<string | null> {
  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
      : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
  return blob ? blobToBase64(blob) : null
}

/** 絵を取り出すための動画。見えないように画面に置く。使い終わったら releaseVideo で片付ける */
export function placeVideo(): HTMLVideoElement {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  // 画面の中に無い動画からは、絵を取り出せないブラウザがある（失敗せずに、何も描かれない）。画面の外や display: none も同じ
  video.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none'
  video.setAttribute('aria-hidden', 'true')
  document.body.append(video)
  return video
}

/** 読み込みをやめ、画面から外す */
export function releaseVideo(video: HTMLVideoElement): void {
  video.removeAttribute('src')
  video.load()
  video.remove()
}

/**
 * 変換できないときの保険として、ブラウザの再生機能で動画の大きさ・長さ・静止画を取り出す。
 * 取り出せなければ、分かった分だけを返す。
 */
export async function probeWithVideoElement(file: File): Promise<VideoMeta> {
  const empty: VideoMeta = { width: null, height: null, duration: null, poster: null }
  const url = URL.createObjectURL(file)
  const video = placeVideo()
  const once = (event: string, ms: number) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), ms)
      video.addEventListener(event, () => (clearTimeout(timer), resolve(true)), { once: true })
      video.addEventListener('error', () => (clearTimeout(timer), resolve(false)), { once: true })
    })
  try {
    video.src = url
    // iPhone の Safari は、これを呼ばないと、大きさと長さしか読まない（絵が届かない）
    video.load()
    if (!(await once('loadedmetadata', 8000))) return empty
    const meta: VideoMeta = { width: video.videoWidth || null, height: video.videoHeight || null, duration: Number.isFinite(video.duration) ? video.duration : null, poster: null }
    video.currentTime = Math.min(1, (meta.duration ?? 0) / 2)
    if (!(await once('seeked', 8000)) || !meta.width || !meta.height) return meta
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(POSTER_WIDTH, meta.width)
    canvas.height = Math.round((canvas.width * meta.height) / meta.width)
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    return { ...meta, poster: await canvasToPoster(canvas).catch(() => null) }
  } catch {
    return empty
  } finally {
    releaseVideo(video)
    URL.revokeObjectURL(url)
  }
}
