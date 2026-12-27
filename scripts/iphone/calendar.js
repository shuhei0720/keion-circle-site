// （調べるための一時的なもの）webcal のリンクを、iPhone のどのアプリが、どう受け取るかを調べる。
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { openSafari, wait } from './driver.js'

const [udid, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const sh = (command) => {
  try {
    return execSync(command, { encoding: 'utf8', timeout: 180_000, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (error) {
    return `（失敗 ${error.status}）${error.stderr ?? ''}${error.stdout ?? ''}`.trim()
  }
}
const say = (title, text) => console.log(`\n### ${title}\n${text.slice(0, 6000)}`)
const shot = (name) => sh(`xcrun simctl io ${udid} screenshot ${out}/${name}.png`)

const root = sh(`xcrun simctl getenv ${udid} IPHONE_SIMULATOR_ROOT`)
say('webcal を受け取ると名乗るアプリ', sh(`for p in "${root}"/Applications/*.app/Info.plist "${root}"/System/Library/CoreServices/*.app/Info.plist; do plutil -convert json -o - "$p" 2>/dev/null | grep -qi 'webcal' && echo "$p" && plutil -convert json -o - "$p" | tr ',' '\\n' | grep -i -B2 -A2 webcal; done; true`))

const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//t//t//JA', 'X-WR-CALNAME:試し', 'BEGIN:VEVENT', 'UID:a@example.com', 'DTSTAMP:20261201T000000Z', 'DTSTART:20270101T090000Z', 'DTEND:20270101T100000Z', 'SUMMARY:試し', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
const seen = []
const site = http.createServer((request, response) => {
  if (request.url.endsWith('.ics')) return response.setHeader('content-type', 'text/calendar; charset=utf-8').end(body)
  const port = request.url.slice(1)
  response.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><p style="padding:200px 40px"><a id="go" style="font-size:24px" href="webcal://localhost:${port}/try.ics">登録</a></p>`)
})
await new Promise((resolve) => site.listen(3997, resolve))
// 通信の1バイト目を記録してから、そのまま中身を返すサーバーへ渡す
const gate = net.createServer((socket) => {
  socket.on('error', () => {})
  socket.once('data', (data) => {
    seen.push(data[0] === 0x16 ? '暗号化' : data.toString('latin1').split('\r\n').slice(0, 6).join(' ; '))
    if (data[0] === 0x16) return socket.destroy()
    const inner = net.connect(3997, 'localhost', () => inner.write(data))
    inner.on('error', () => socket.destroy())
    socket.pipe(inner).pipe(socket)
  })
})
await new Promise((resolve) => gate.listen(3998, resolve))

async function look(name) {
  shot(name)
  say(`${name}: 届いた通信`, seen.splice(0).join('\n') || 'なし')
}
say('simctl openurl', sh(`xcrun simctl openurl ${udid} webcal://localhost:3998/try.ics`))
for (const seconds of [5, 15]) {
  await wait(seconds * 1000)
  await look(`openurl-${seconds}`)
}
const logOf = () => sh(`xcrun simctl spawn ${udid} log show --last 2m --style compact --info --predicate '(eventMessage CONTAINS[c] "webcal" OR eventMessage CONTAINS[c] "try.ics" OR eventMessage CONTAINS[c] "localhost:3998" OR process == "MobileCal")' | tail -60 | cut -c1-400`)
say('記録（openurl のあと）', logOf())

const phone = await openSafari(udid, out)
await phone.go('http://localhost:3997/3998')
await phone.until('document.querySelector("#go") !== null')
await phone.tapWeb('#go')
for (const seconds of [3, 10]) {
  await wait(seconds * 1000)
  await look(`tap-${seconds}`)
}
await phone.native()
await phone.shot('tap-source', { source: true })
say('記録（リンクを押したあと）', logOf())
const buttons = await phone.find("type == 'XCUIElementTypeButton'", { timeout: 0 })
say('Safari の側のボタン', (await Promise.all(buttons.slice(0, 40).map((id) => phone.label(id).catch(() => '?')))).join(' / '))
// カレンダーが前に出ているなら、その画面の部品を読む
for (const bundle of ['com.apple.mobilecal', 'com.apple.Preferences']) say(bundle, JSON.stringify(await phone.run('mobile: queryAppState', { bundleId: bundle }).catch((error) => error.message)))
process.exit(0)
