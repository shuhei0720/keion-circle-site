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

// 開いたメニューが Safari の案内と一緒に閉じると、選ぶ前に cancel が届く。欄を押すたびに、記録を空に戻す
const page = ({ accept, single }) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<p>試し</p><input type="file" id="pick" style="font-size:20px" accept="${accept}" ${single ? '' : 'multiple'}>
<script>window.got = []; const input = document.querySelector('input'); input.addEventListener('click', () => { window.got = [] })
  for (const type of ['change', 'cancel'])
  input.addEventListener(type, () => window.got.push({ type, files: [...input.files].map((f) => [f.name, f.type, f.size]) }))</script>`
http.createServer((request, response) => response.setHeader('content-type', 'text/html; charset=utf-8').end(page(CASES[Number(request.url.slice(1))] ?? CASES[0]))).listen(3999)

const phone = await openSafari(udid, out)
const failed = []
for (const [index, options] of CASES.entries()) {
  const { name } = options
  try {
    await phone.web()
    await phone.go(`http://localhost:3999/${index}`)
    await phone.until(`location.pathname === "/${index}" && document.readyState === "complete"`, 120_000)
    await pickFromLibrary(phone, '#pick', options)
    const got = await phone.until('window.got.length > 0 && window.got', 60_000)
    console.log(name, JSON.stringify(got))
    const [{ type, files }] = got
    const arrived = type === 'change' && files.length === (options.count ?? 1) && files.every(([, , size]) => size > 0)
    // 写真と動画の両方を選べる欄は、比べるために試すだけ。サイトでは使っていない
    if (!arrived && !name.startsWith('mixed-')) failed.push(name)
  } catch (error) {
    failed.push(name)
    console.log(name, `失敗: ${error.message}`)
    await phone.shot(`${name}-error`, { source: true }).catch(() => {})
    await closePicker(phone).catch(() => {})
  }
}
await phone.close()
console.log(failed.length > 0 ? `届かなかった: ${failed.join('、')}` : 'すべて届いた')
process.exit(failed.length > 0 ? 1 : 0)
