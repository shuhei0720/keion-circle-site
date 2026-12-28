// iPhone の「ホーム画面に追加」を、シミュレータの画面ごと録画する。押した場所と時刻も書き出す。
// 使い方: node scripts/iphone/record-install.js <シミュレータの UDID> [書き出す先]
import { spawn } from 'node:child_process'
import dns from 'node:dns/promises'
import fs from 'node:fs'
import path from 'node:path'
import { openSafari, wait } from './driver.js'

const HOST = 'bold-osaka-keion.fyi'
const [udid, out = 'iphone-result'] = process.argv.slice(2)

// 本物のサイトを開いて操作しないように、住所が手元に向いているときだけ撮る
if ((await dns.lookup(HOST)).address !== '127.0.0.1') throw new Error(`${HOST} が、手元のサイトに向いていません`)

const phone = await openSafari(udid, out, { 'appium:language': 'ja', 'appium:locale': 'ja_JP' })
await phone.dismissWindow()
await phone.web()
await phone.go(`https://${HOST}/auth/signin`)
await phone.typeWeb('#signin-email', 'admin@example.com')
await phone.typeWeb('#signin-password', 'password123')
await phone.tapWeb('form .btn-primary')
await phone.until('document.querySelector(".site-nav")?.innerText.includes("マイページ")', 60_000)
await wait(3000)
await phone.dismissWindow()
await phone.shot('before', { source: true })

const events = []
const film = spawn('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec', 'h264', '--force', path.join(out, 'install.mov')])
const ended = new Promise((resolve) => film.on('close', resolve))
await new Promise((resolve, reject) => {
  film.stderr.on('data', (data) => String(data).includes('Recording started') && resolve())
  film.on('close', () => reject(new Error('録画が始まらない')))
})
const from = Date.now()

/** 名前の合う部品のうち、画面に見えているもの */
async function visible(names, timeout) {
  const quoted = names.map((name) => `'${name}'`).join(', ')
  const found = await phone.find(`(label IN {${quoted}} OR name IN {${quoted}}) AND visible == true`, { timeout })
  return found[0]
}

/** 部品を1つ押す。押す場所と時刻を残す */
async function tap(step, names) {
  const target = await visible(names, 20_000)
  if (!target) throw new Error(`「${names.join('・')}」が見えない`)
  const { x, y, width, height } = await phone.rect(target)
  const at = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
  events.push({ step, ...at, time: Date.now() - from })
  await phone.press(at.x, at.y, 100)
  events.at(-1).pressed = Date.now() - from
  await wait(2500)
  await phone.shot(`step-${step}`, { source: true })
}

try {
  await wait(1500)
  // 新しい Safari は、共有が「…」の中にある
  if (!(await visible(['共有', 'ShareButton'], 1000))) await tap(1, ['その他', 'MoreMenuButton', 'さらに表示'])
  await tap(1, ['共有', 'ShareButton'])
  for (let i = 0; i < 6 && !(await visible(['ホーム画面に追加'], 1000)); i++) {
    events.push({ step: 2, scroll: true, time: Date.now() - from })
    await phone.drag(200, 700, 420)
    await wait(1000)
  }
  await tap(2, ['ホーム画面に追加'])
  await tap(3, ['追加'])
  await tap(4, ['BOLD軽音'])
  await wait(5000)
  await phone.shot('after', { source: true })
} catch (error) {
  await phone.shot('error', { source: true }).catch(() => {})
  throw error
} finally {
  fs.writeFileSync(path.join(out, 'install.json'), JSON.stringify(events, null, 2))
  film.kill('SIGINT')
  await ended
  await phone.close().catch(() => {})
}
