// iPhone の写真を選ぶ画面で、選べるものの指定（accept）ごとに、選んだものがサイトに届くかを調べる。
// 使い方: node scripts/iphone/probe.js <シミュレータの番号> <写真を置く場所>
import http from 'node:http'
import { openSafari } from './driver.js'
import { closePicker, pickFromLibrary } from './picker.js'

const [udid, out] = process.argv.slice(2)
const VIDEO = 'video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi'
const CASES = [
  { name: 'photo-1', accept: 'image/*', count: 1 },
  { name: 'photo-3', accept: 'image/*', count: 3 },
  { name: 'mixed-photo-1', accept: `image/*,${VIDEO}`, count: 1 },
  { name: 'mixed-photo-3', accept: `image/*,${VIDEO}`, count: 3 },
  { name: 'mixed-both-3', accept: `image/*,${VIDEO}`, kinds: ['Photo', 'Video'], count: 3 },
  { name: 'mixed-plain-photo-1', accept: 'image/*,video/*', count: 1 },
  { name: 'video-2', accept: VIDEO, kinds: ['Video'], count: 2 },
  { name: 'photo-single', accept: 'image/*', single: true },
]

const page = ({ accept, single }) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<p>試し</p><input type="file" id="pick" style="font-size:20px" accept="${accept}" ${single ? '' : 'multiple'}>
<script>window.got = []; const input = document.querySelector('input'); for (const type of ['change', 'cancel'])
  input.addEventListener(type, () => window.got.push({ type, files: [...input.files].map((f) => [f.name, f.type, f.size]) }))</script>`
http.createServer((request, response) => response.setHeader('content-type', 'text/html; charset=utf-8').end(page(CASES[Number(request.url.slice(1))] ?? CASES[0]))).listen(3999)

const phone = await openSafari(udid, out)
const results = {}
for (const [index, options] of CASES.entries()) {
  const { name } = options
  try {
    await phone.web()
    await phone.go(`http://localhost:3999/${index}`)
    await pickFromLibrary(phone, '#pick', options)
    results[name] = await phone.until('window.got.length > 0 && window.got', 60_000)
  } catch (error) {
    results[name] = `失敗: ${error.message}`
    await phone.shot(`${name}-error`, { source: true }).catch(() => {})
    await closePicker(phone).catch(() => {})
  }
  console.log(name, JSON.stringify(results[name]))
}
await phone.close()
process.exit(Object.values(results).some((result) => typeof result === 'string') ? 1 : 0)
