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
const addresses = await dns.lookup(HOST, { all: true })
if (!addresses.every(({ address }) => ['127.0.0.1', '::1'].includes(address))) throw new Error(`${HOST} が、手元のサイトに向いていません`)

const phone = await openSafari(udid, out, { 'appium:language': 'ja', 'appium:locale': 'ja_JP' })
await phone.dismissWindow()
await phone.open(`https://${HOST}/auth/signin`)
await phone.typeWeb('#signin-email', 'admin@example.com')
await phone.typeWeb('#signin-password', 'password123')
await phone.tapWeb('form .btn-primary')
await phone.until('document.querySelector(".site-nav")?.innerText.includes("マイページ")', 60_000)
await wait(3000)
await phone.dismissWindow()
await phone.web()
await phone.run('window.scrollTo(0, 0)')
// 待ち時間を詰めると、波がちらつく。ほかの使い方の動画と同じように隠す
await phone.run("document.querySelector('.header-wave').style.visibility = 'hidden'")
await phone.native()
await wait(1000)
await phone.shot('before', { source: true })

const events = []
const film = spawn('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec', 'h264', '--force', path.join(out, 'install.mov')])
const ended = new Promise((resolve) => film.on('close', resolve))
await new Promise((resolve, reject) => {
  film.stderr.on('data', (data) => String(data).includes('Recording started') && resolve())
  film.on('close', () => reject(new Error('録画が始まらない')))
})
const from = Date.now()

const SHARE = ['共有', 'ShareButton']
const INSTALL = ['ホーム画面に追加']
const ICON = ['BOLD軽音']

/** 名前の合う部品のうち、画面に見えているもの */
async function visible(names, timeout) {
  const quoted = names.map((name) => `'${name}'`).join(', ')
  // 追加の画面の、名前の欄にも同じ言葉が入っている。ホーム画面に並ぶものだけを見る
  const icon = names === ICON ? "type == 'XCUIElementTypeIcon' AND " : ''
  const found = await phone.find(`${icon}(label IN {${quoted}} OR name IN {${quoted}}) AND visible == true`, { timeout })
  return found[0]
}

/** 動いている間は位置が変わるので、2回続けて同じになるまで待つ */
async function settled(id) {
  let last = ''
  for (let i = 0; i < 20; i++) {
    const rect = await phone.rect(id)
    if (JSON.stringify(rect) === last) return rect
    last = JSON.stringify(rect)
    await wait(500)
  }
  throw new Error('押す所が動き続けている')
}

/** 共有の一覧の中の部品は、位置が、一覧の上の端から伝わる。その端の位置（iPhone 17。半分だけ開いているときと、いっぱいに開いたとき） */
const HALF = 477
const TOP = 62

/**
 * 部品を1つ押し、次の部品が出たことを確かめる。出なければ、ずれを変えて押し直す。
 * 押した場所と時刻を残す（押し直したときは、効いた回）
 * @param {string[]} next 押したあとに出る部品の名前
 * @param {number[]} shifts 試すずれ。先に書いたほうから
 */
async function tap(step, names, next, shifts = [0]) {
  for (const shift of shifts) {
    const target = await visible(names, 20_000)
    if (!target) throw new Error(`「${names.join('・')}」が見えない`)
    const { x, y, width, height } = await settled(target)
    const event = { step, name: names[0], x: Math.round(x + width / 2), y: Math.round(y + height / 2) + shift, shift, time: Date.now() - from }
    await phone.press(event.x, event.y, 100)
    event.pressed = Date.now() - from
    // アプリが切り替わる間は、1回の問いかけに30秒近くかかる
    if (!(await visible(next, 60_000))) continue
    events.push({ ...event, shown: Date.now() - from })
    await wait(2000)
    return phone.shot(`step-${events.length}`, { source: true })
  }
  throw new Error(`「${names.join('・')}」を押しても、「${next.join('・')}」が出ない`)
}

try {
  await wait(1500)
  // 新しい Safari は、共有が「…」の中にある
  if (!(await visible(SHARE, 1000))) await tap(1, ['その他', 'MoreMenuButton', 'さらに表示'], SHARE)
  await tap(1, SHARE, ['表示を増やす', ...INSTALL])
  if (!(await visible(INSTALL, 1000))) await tap(2, ['表示を増やす'], INSTALL, [HALF])
  await tap(2, INSTALL, ['追加'], [TOP])
  await tap(3, ['追加'], ICON)
  await tap(4, ICON, ['ログイン', 'マイページ'])
  await wait(3000)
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
