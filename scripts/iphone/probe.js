// iPhone の写真を選ぶ画面で、選べるものの指定（accept）ごとに、選んだものがサイトに届くかを調べる。
// 使い方: node scripts/iphone/probe.js <シミュレータの番号> <写真を置く場所>
import http from 'node:http'
import { openSafari, wait } from './driver.js'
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
const VALUES = { time: '23:30', date: '2027-02-06', 'datetime-local': '2027-02-06T13:00' }
const form = (type) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><form onsubmit="event.preventDefault(); window.sent = (window.sent || 0) + 1"><p><input id="t" type="${type}" value="${VALUES[type]}" style="font-size:20px"></p><p style="margin-top:200px"><button style="font-size:20px">送る</button></p></form>`
http.createServer((request, response) => response.setHeader('content-type', 'text/html; charset=utf-8').end(request.url.startsWith('/form-') ? form(request.url.slice(6).split('?')[0]) : page(CASES[Number(request.url.slice(1))] ?? CASES[0]))).listen(3999)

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
// 測り（あとで消す）
const look = () => phone.run('const f = document.querySelector("#t"); return `値「${f.value}」badInput=${f.validity.badInput} valid=${f.checkValidity()} 送れた=${window.sent || 0}`')
for (const type of ['time', 'date', 'datetime-local']) {
  try {
    await phone.web()
    await phone.go(`http://localhost:3999/form-${type}`)
    await phone.until(`location.pathname === "/form-${type}" && document.readyState === "complete"`, 120_000)
    console.log(type, 'はじめ', await look())
    await phone.run('document.querySelector("#t").value = ""; return 1')
    await phone.tapWeb('button')
    await wait(1000)
    console.log(type, 'プログラムで空', await look())
    await phone.go(`http://localhost:3999/form-${type}?2`)
    await phone.until('location.search === "?2" && document.readyState === "complete"', 120_000)
    await phone.tapWeb('#t')
    await wait(2000)
    await phone.shot(`${type}-open`, { source: true })
    const buttons = await phone.find("type == 'XCUIElementTypeButton'")
    console.log(type, 'ボタン', JSON.stringify(await Promise.all(buttons.slice(0, 40).map((id) => phone.label(id)))))
    const [reset] = await phone.find("type == 'XCUIElementTypeButton' AND label IN {'Reset', 'リセット', 'Clear', '消去'}")
    if (reset) await phone.tap(reset)
    await wait(1500)
    await phone.shot(`${type}-reset`)
    await phone.web()
    console.log(type, reset ? 'リセットを押した' : 'リセットが無い', await look())
    await phone.closeKeyboard()
    await phone.tapWeb('button')
    await wait(1000)
    console.log(type, '送ったあと', await look())
    await phone.shot(`${type}-sent`)
  } catch (error) {
    console.log(type, `失敗: ${error.message}`)
    await phone.shot(`${type}-error`, { source: true }).catch(() => {})
  }
}
await phone.close()
console.log(failed.length > 0 ? `届かなかった: ${failed.join('、')}` : 'すべて届いた')
process.exit(failed.length > 0 ? 1 : 0)
