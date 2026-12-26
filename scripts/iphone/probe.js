// iPhone の写真を選ぶ画面で、選べるものの指定（accept）ごとに、選んだものがサイトに届くかを調べる。
// 使い方: node scripts/iphone/probe.js <シミュレータの番号> <写真を置く場所>
import http from 'node:http'
import { openSafari, wait } from './driver.js'

const [udid, out] = process.argv.slice(2)
const VIDEO = 'video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi'
const CASES = [
  { name: 'photo-only', accept: 'image/*', pick: 1 },
  { name: 'photo-only-3', accept: 'image/*', pick: 3 },
  { name: 'mixed-1', accept: `image/*,${VIDEO}`, pick: 1 },
  { name: 'mixed-3', accept: `image/*,${VIDEO}`, pick: 3 },
  { name: 'mixed-plain-1', accept: 'image/*,video/*', pick: 1 },
  { name: 'video-only', accept: VIDEO, pick: 1 },
]

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>input{display:block;margin:18px 0;font-size:18px}</style>
${CASES.map(({ name, accept }) => `<label>${name}<input type="file" id="${name}" accept="${accept}" multiple></label>`).join('')}
<script>window.got = {}; for (const input of document.querySelectorAll('input')) for (const type of ['click', 'change', 'cancel'])
  input.addEventListener(type, () => (window.got[input.id] ??= []).push({ type, files: [...input.files].map((f) => [f.name, f.type, f.size]) }))</script>`
http.createServer((_, response) => response.setHeader('content-type', 'text/html; charset=utf-8').end(page)).listen(3999)

const phone = await openSafari(udid, out)
const results = {}
for (const { name, pick } of CASES) {
  try {
    await phone.web()
    await phone.go('http://localhost:3999/')
    await phone.tapWeb(`#${name}`)
    await phone.native()
    const [library] = await phone.find("label IN {'Photo Library', '写真ライブラリ'}")
    if (!library) {
      await phone.shot(`${name}-no-menu`, { source: true })
      results[name] = 'メニューが出ない'
      continue
    }
    await phone.shot(`${name}-menu`)
    await phone.tap(library)
    await wait(4000)
    await phone.shot(`${name}-picker`, { source: true })
    const photos = await phone.find("type == 'XCUIElementTypeImage' AND (label BEGINSWITH 'Photo' OR label BEGINSWITH 'Video' OR label BEGINSWITH 'Live' OR label BEGINSWITH '写真' OR label BEGINSWITH 'ビデオ')", { timeout: 20_000 })
    console.log(name, '並んでいる数', photos.length, await Promise.all(photos.slice(0, 8).map((id) => phone.label(id))))
    for (const id of photos.slice(0, pick)) await phone.tap(id)
    await wait(800)
    await phone.shot(`${name}-picked`, { source: true })
    const [add] = await phone.find("type == 'XCUIElementTypeButton' AND label IN {'Add', 'Done', '追加', '完了'}", { timeout: 5000 })
    if (add) await phone.tap(add)
    await wait(6000)
    await phone.shot(`${name}-after`)
    await phone.web()
    results[name] = await phone.run('return window.got')
  } catch (error) {
    results[name] = `失敗: ${error.message}`
    await phone.shot(`${name}-error`, { source: true }).catch(() => {})
  }
  console.log(name, JSON.stringify(results[name]))
}
console.log('結果\n' + JSON.stringify(results, null, 2))
await phone.close()
process.exit(0)
