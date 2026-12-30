// 測り（あとで消す）。サムネ用の写真を取る流れ（src/features/youtube/thumbnail/take-photos.ts）を、1歩ずつ時間を付けて動かす。ブラウザの中で動く
export async function seek({ url, cross, asBlob, draw = 'all', keep, rest, attach, frames = 8, limit = 3000 }) {
  const video = document.createElement('video')
  const started = performance.now()
  const now = () => Math.round(performance.now() - started)
  const log = []
  const wait = (type, ms = limit) => new Promise((resolve) => {
    const finish = (ok) => {
      clearTimeout(timer)
      video.removeEventListener(type, success)
      video.removeEventListener('error', failure)
      resolve(ok)
    }
    const success = () => finish(true)
    const failure = () => finish(false)
    const timer = setTimeout(failure, ms)
    video.addEventListener(type, success)
    video.addEventListener('error', failure)
  })
  const canvasOf = (width, height, reads) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: reads })
    context.imageSmoothingQuality = 'high'
    return { canvas, context }
  }
  if (cross) video.crossOrigin = 'anonymous'
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  if (attach) {
    video.style.cssText = attach
    document.body.append(video)
  }
  video.src = asBlob ? URL.createObjectURL(await (await fetch(url)).blob()) : url
  video.load()
  if (!(await wait('loadedmetadata'))) return `読めない ${video.error?.code}`
  log.push(`${now()}:読めた(${video.readyState})`)
  let misses = 0
  let taken = 0
  for (let i = 0; i < frames && misses < 2; i += 1) {
    const at = now()
    const events = []
    const note = (event) => events.push(`${event.type}(${video.readyState})+${now() - at}`)
    for (const type of ['seeking', 'seeked', 'loadeddata', 'canplay', 'waiting', 'stalled', 'emptied', 'timeupdate']) video.addEventListener(type, note)
    const arrived = wait('seeked')
    video.currentTime = (video.duration * (i + 0.5)) / frames
    const seeked = await arrived
    const state = video.readyState
    const shown = seeked && (state >= 2 || (await wait('loadeddata')))
    const steps = []
    const time = async (name, run) => {
      const from = performance.now()
      const result = await run()
      steps.push(`${name}${Math.round(performance.now() - from)}`)
      return result
    }
    if (shown && draw !== 'none') {
      const small = canvasOf(160, Math.max(1, Math.round((160 * video.videoHeight) / video.videoWidth)), true)
      await time('絵', () => small.context.drawImage(video, 0, 0, small.canvas.width, small.canvas.height))
      const pixels = await time('色', () => small.context.getImageData(0, 0, small.canvas.width, small.canvas.height))
      if (pixels.data.some((value, index) => index % 4 !== 3 && value > 16)) taken += 1
      if (draw === 'all') {
        const photo = canvasOf(video.videoWidth, video.videoHeight, false)
        await time('大', () => photo.context.drawImage(video, 0, 0, photo.canvas.width, photo.canvas.height))
        const blob = await time('写', () => new Promise((resolve) => photo.canvas.toBlob(resolve, 'image/jpeg', 0.85)))
        if (!blob) steps.push('写真なし')
        if (!keep) photo.canvas.width = 0
      }
      if (!keep) small.canvas.width = 0
    }
    if (rest) await new Promise((resolve) => setTimeout(resolve, rest))
    misses = shown ? 0 : misses + 1
    if (!shown) {
      // 止まったあと、もう一度進めると動くか
      const again = wait('seeked')
      video.currentTime = (video.duration * (i + 0.6)) / frames
      steps.push(`やり直し=${await again}(${video.readyState})`)
    }
    for (const type of ['seeking', 'seeked', 'loadeddata', 'canplay', 'waiting', 'stalled', 'emptied', 'timeupdate']) video.removeEventListener(type, note)
    if (!shown || i < 1 || now() - at > 1000) log.push(`#${i}@${video.currentTime.toFixed(2)} ${shown ? '○' : '×'}(${state}) ${now() - at}ミリ秒 [${events.join(' ')}] ${steps.join(' ')}`)
  }
  const total = now()
  video.removeAttribute('src')
  video.load()
  video.remove()
  return `${misses ? '★止まった' : '全部進んだ'} 絵あり${taken} 合計${total}ミリ秒 ${log.join(' / ')}`
}

const HIDDEN = 'position:fixed;top:0;left:0;pointer-events:none;'
export const WAYS = {
  いまの形: {},
  画面に置く: { attach: 'x' },
  '透明・1ピクセル': { attach: `${HIDDEN}width:1px;height:1px;opacity:0` },
  '透明・そのまま': { attach: `${HIDDEN}opacity:0` },
  'ほぼ透明・1ピクセル': { attach: `${HIDDEN}width:1px;height:1px;opacity:0.01` },
  '画面の外': { attach: `${HIDDEN}left:-9999px` },
  '裏に置く': { attach: `${HIDDEN}width:1px;height:1px;z-index:-1` },
  '見えない指定': { attach: `${HIDDEN}visibility:hidden` },
  '出さない指定': { attach: 'display:none' },
}
