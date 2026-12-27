// 選んだ動画の長さを、送る前に端末の中で読む（ブラウザ専用）。

/** これだけ待っても読めなければ、分からないものとして先へ進む */
const TIMEOUT_MS = 5000

/** 動画の長さ（秒）。このブラウザで開けない形式などで、分からなければ null */
export async function readVideoSeconds(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.preload = 'metadata'
  video.muted = true
  try {
    return await new Promise((resolve) => {
      setTimeout(() => resolve(null), TIMEOUT_MS)
      video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? video.duration : null)
      video.onerror = () => resolve(null)
      video.src = url
    })
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
