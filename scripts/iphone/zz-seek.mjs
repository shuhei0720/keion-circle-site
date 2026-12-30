// 測り（あとで消す）。動画の途中へ進む操作（seek）が終わるかを、読み込み方を変えて見る。ブラウザの中で動く
export async function seek({ url, cross, asBlob, waitData, again, attach, limit = 4000 }) {
  const video = document.createElement('video')
  const started = performance.now()
  const log = []
  const note = (text) => log.push(`${Math.round(performance.now() - started)}:${text}`)
  for (const type of ['loadstart', 'durationchange', 'loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough', 'suspend', 'stalled', 'waiting', 'seeking', 'seeked', 'error', 'emptied'])
    video.addEventListener(type, () => note(`${type}(${video.readyState}/${video.networkState})${video.error ? `「${video.error.code} ${video.error.message}」` : ''}`))
  const wait = (type, ms = limit) => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms)
    video.addEventListener(type, () => (clearTimeout(timer), resolve(true)), { once: true })
    video.addEventListener('error', () => (clearTimeout(timer), resolve(false)), { once: true })
  })
  if (cross) video.crossOrigin = 'anonymous'
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  if (attach) document.body.append(video)
  let source = url
  if (asBlob) source = URL.createObjectURL(await (await fetch(url)).blob())
  video.src = source
  video.load()
  const ready = await wait('loadedmetadata')
  if (ready && waitData && video.readyState < 2) await wait('loadeddata')
  const done = []
  if (ready) {
    const range = video.seekable.length ? `${video.seekable.start(0)}-${video.seekable.end(0).toFixed(2)}` : 'なし'
    note(`進める範囲=${range} 長さ=${video.duration.toFixed(2)} ${video.videoWidth}x${video.videoHeight}`)
    for (let i = 0; i < 4; i += 1) {
      const target = (video.duration * (i + 0.5)) / 4
      const arrived = wait('seeked')
      video.currentTime = target
      let ok = await arrived
      if (!ok && again) {
        const second = wait('seeked')
        video.currentTime = target + 0.01
        ok = (await second) && 'やり直しで'
      }
      done.push(`${ok}@${video.currentTime.toFixed(2)}/${video.readyState}`)
      if (!ok && !again) break
    }
  }
  video.removeAttribute('src')
  video.load()
  video.remove()
  return `進んだ=[${done}] ${log.join(' ')}`
}

export const WAYS = {
  いまの形: {},
  絵を待つ: { waitData: true },
  もう一度: { again: true },
  画面に置く: { attach: true },
}
