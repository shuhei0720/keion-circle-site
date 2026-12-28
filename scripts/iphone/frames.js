// 調べるための一時の台本。iPhone の Safari で、動画からコマを取り出せるやり方を比べる。
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { openSafari, wait } from './driver.js'

const [udid, out] = process.argv.slice(2)
const FILES = ['clip.mp4', 'iphone-spatial.mov', 'attendance.mp4']
const MODES = ['load', 'now', 'play-pause', 'hash', 'load']
const PLANS = ['blob', 'url'].flatMap((source) => FILES.flatMap((file) => MODES.map((mode) => [mode, file, source])))

const page = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<h1 style="font-size:16px">試し</h1><div id="stage"></div><pre id="note" style="font-size:9px;white-space:pre-wrap"></pre>
<script>
  window.report = {}
  const EVENTS = ['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'seeking', 'seeked', 'playing', 'pause', 'suspend', 'stalled', 'waiting', 'error']
  async function tryOne(mode, file, source) {
    const row = { events: [], frames: [], play: null }
    const begin = performance.now(), at = () => Math.round(performance.now() - begin)
    const response = source === 'blob' ? await fetch('http://localhost:3998/' + file) : null
    const type = file.endsWith('.mov') ? 'video/quicktime' : 'video/mp4'
    const url = response ? URL.createObjectURL(new File([await response.arrayBuffer()], file, { type })) : 'http://localhost:3998/' + file
    const video = document.createElement('video')
    if (source === 'url') video.crossOrigin = 'anonymous'
    video.muted = true; video.playsInline = true; video.preload = 'auto'
    if (mode === 'autoplay') video.autoplay = true
    if (mode.startsWith('attached')) { video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none'; document.body.append(video) }
    for (const name of EVENTS) video.addEventListener(name, () => row.events.push(name + '@' + at() + '/' + video.readyState))
    const waitFor = (name, ms) => new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), ms)
      video.addEventListener(name, () => (clearTimeout(timer), resolve(true)), { once: true })
      video.addEventListener('error', () => (clearTimeout(timer), resolve(false)), { once: true })
    })
    try {
      const metadata = waitFor('loadedmetadata', 5000)
      video.src = mode === 'hash' ? url + '#t=0.001' : url
      if (mode === 'load') video.load()
      if (!(await metadata)) return { ...row, end: 'metadata が来ない' }
      row.size = video.videoWidth + 'x' + video.videoHeight + ' ' + video.duration
      if (mode.includes('play') && mode !== 'autoplay') {
        row.play = await Promise.race([video.play().then(() => 'ok', (error) => error.name + ': ' + error.message), new Promise((resolve) => setTimeout(resolve, 4000, 'timeout'))])
        if (mode !== 'play-kept') video.pause()
      }
      if (mode === 'autoplay') { await waitFor('playing', 3000); video.pause() }
      let misses = 0
      for (let i = 0; i < 6 && misses < 2; i += 1) {
        const from = at(), arrived = waitFor('seeked', 4000)
        video.currentTime = (video.duration * (i + 0.5)) / 6
        const seeked = await arrived
        const data = video.readyState >= 2 || (await waitFor('loadeddata', 4000))
        const canvas = document.createElement('canvas'); canvas.width = 48; canvas.height = 27
        const context = canvas.getContext('2d', { willReadFrequently: true })
        context.drawImage(video, 0, 0, 48, 27)
        const pixels = context.getImageData(0, 0, 48, 27).data
        let sum = 0, square = 0, hash = 0
        for (let p = 0; p < pixels.length; p += 4) { const v = pixels[p] + pixels[p + 1] + pixels[p + 2]; sum += v; square += v * v; hash = (hash * 31 + v) >>> 0 }
        const n = pixels.length / 4
        row.frames.push({ i, ms: at() - from, seeked, data, ready: video.readyState, at: +video.currentTime.toFixed(2), mean: Math.round(sum / n), spread: Math.round(Math.sqrt(Math.max(0, square / n - (sum / n) ** 2))), hash: hash.toString(36) })
        misses = seeked && data ? 0 : misses + 1
      }
      return { ...row, end: at() }
    } catch (error) {
      return { ...row, end: error.name + ': ' + error.message }
    } finally {
      video.removeAttribute('src'); video.load(); video.remove()
      if (source === 'blob') URL.revokeObjectURL(url)
    }
  }
  // だれも画面に触らないまま、続けて試す
  window.all = []
  setTimeout(async () => {
    for (const [mode, file, source] of ${JSON.stringify(PLANS)}) window.all.push(JSON.stringify([[source, file, mode].join(' '), navigator.userActivation && navigator.userActivation.hasBeenActive, await tryOne(mode, file, source)]))
    window.finished = true
  }, 3000)
  window.go = (mode, file, source) => { window.last = null; tryOne(mode, file, source).then((row) => { window.last = JSON.stringify(row); document.querySelector('#note').textContent = mode + ' ' + file + ' ' + source + '\\n' + window.last.slice(0, 600) }) }
</script></html>`
http.createServer((request, response) => response.setHeader('content-type', 'text/html; charset=utf-8').end(page)).listen(3999)
// 保存先（別の住所。CORS と Range に答える）の代わり
http
  .createServer((request, response) => {
    const file = fs.readFileSync(path.join(request.url.includes('attendance') ? 'public/guide-clips' : 'e2e/fixtures', path.basename(request.url)))
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? '') ?? []
    const start = Number(from ?? 0)
    const end = to ? Math.min(Number(to), file.length - 1) : file.length - 1
    response.writeHead(from === undefined ? 200 : 206, {
      'content-type': request.url.endsWith('.mov') ? 'video/quicktime' : 'video/mp4',
      'access-control-allow-origin': '*',
      'accept-ranges': 'bytes',
      'content-length': end - start + 1,
      ...(from !== undefined && { 'content-range': `bytes ${start}-${end}/${file.length}` }),
    })
    response.end(file.subarray(start, end + 1))
  })
  .listen(3998)

const phone = await openSafari(udid, out)
await phone.dismissWindow()
await phone.web()
await phone.go('http://localhost:3999/')
await phone.until('typeof window.go === "function"', 120_000)
const rows = []
for (;;) {
  const [done, ...more] = await phone.run('return [Boolean(window.finished), ...window.all.slice(arguments[0])]', rows.length)
  for (const text of more) {
    const [name, touched, row] = JSON.parse(text)
    rows.push([name, touched, row])
    const good = row.frames.filter((frame) => frame.seeked && frame.data && frame.spread > 5)
    console.log(`${name} | 触った ${touched} | ${row.size} | 取れた ${good.length}/${row.frames.length}、違う絵 ${new Set(good.map(({ hash }) => hash)).size}、再生 ${row.play}、終わり ${row.end} | ${row.events.join(' ')}`)
  }
  fs.writeFileSync(path.join(out, 'frames.json'), JSON.stringify(rows, null, 1))
  if (done && more.length === 0) break
  await wait(3000)
}
await phone.shot('frames')
await phone.close()
process.exit(0)
