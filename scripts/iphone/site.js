// iPhone のシミュレータの Safari で、このサイト（http://localhost:3000）を動かして確かめる。
// 使い方: node scripts/iphone/site.js <シミュレータの番号> <写真を置く場所>（先に npm run dev:seed でデータを入れ、サイトを起動しておく）
import { execFileSync } from 'node:child_process'
import { createServer, request } from 'node:http'
import { PrismaClient } from '@prisma/client'
import { assertLocalDatabase } from '../lib/assert-local-database.js'
import { openSafari, wait } from './driver.js'
import { closePicker, pickFromLibrary } from './picker.js'

const SITE = 'http://localhost:3000'
const [udid, out] = process.argv.slice(2)
// 報告を公開し、アイコンを変えるので、手元の DB につないだサイトだけで動かす
assertLocalDatabase(process.env.DATABASE_URL)
const phone = await openSafari(udid, out)
const results = []

/** 1つずつ試す。途中で失敗しても、次へ進む */
async function check(name, run) {
  try {
    await phone.dismissWindow()
    await phone.web()
    const note = await run()
    results.push([true, name, note ?? ''])
  } catch (error) {
    const record = await touches().catch(() => '')
    results.push([false, name, record && !error.message.includes(record) ? `${error.message}（指の動き: ${record}）` : error.message])
    await phone.shot('error', { source: true }).catch(() => {})
    await closePicker(phone).catch(() => {})
  }
  console.log(results.at(-1).join(' | '))
}

/** ページを開く。落ちたときに原因を追えるように、指の動きを記録しはじめる */
async function open(path) {
  await phone.open(SITE + path)
  // 記録を始められなくても、試しは続ける
  await recordTouches().catch(() => {})
}

/** iPhone 側の画面で、名前の合うボタンがあれば押す */
async function pressIfShown(labels, timeout) {
  await phone.native()
  const [button] = await phone.find(`type == 'XCUIElementTypeButton' AND label IN {${labels.map((label) => `'${label}'`).join(', ')}}`, { timeout })
  if (button) await phone.tap(button)
  await phone.web()
  return Boolean(button)
}

/** 指が触れてから、押したことになるまでの動きを記録する */
const recordTouches = () =>
  phone.run(`const first = !window.touches; window.touches = []; window.touchesFrom = performance.now()
    for (const type of first ? ['touchstart', 'touchend', 'touchcancel', 'mousemove', 'mousedown', 'click', 'submit', 'focusin', 'focusout', 'scroll', 'invalid'] : [])
      addEventListener(type, (event) => window.touches.push(type + '@' + Math.round(performance.now() - window.touchesFrom) + (event.target.id ? '#' + event.target.id : ':' + (event.target.tagName || 'page'))), { capture: true, passive: true })`)
const touches = () => phone.run('return window.touches.filter((touch, i, all) => touch.split("@")[0] !== all[i - 1]?.split("@")[0]).slice(-14).join(" ")')

/**
 * 送信のボタンを押し、条件（JavaScript の式）のとおりになるまで待つ。
 * GitHub の Mac が遅いと、指が触れた合図と離した合図がほぼ同時に届き、押したと扱われないことがある。
 * 押した合図（click）が画面に届いていないときだけ、もう1度押す。届いたのに進まなければ、サイトの不具合
 */
async function pressToSend(css, expression) {
  const arrived = `(${expression} || window.touches?.some((touch) => touch.startsWith("click@")))`
  await recordTouches()
  await phone.tapWeb(css)
  await phone.until(arrived, 10_000).catch(() => {})
  // 返事が来なかっただけかもしれないので、押し直す前に、届いていないことを確かめる
  if ((await phone.until(`${arrived} ? "arrived" : "lost"`)) === 'lost') {
    console.log(`押し直す: ${await touches()}`)
    await phone.tapWeb(css)
  }
  return phone.until(expression, 60_000)
}

// 活動報告の「公開する」。見えているボタンは、確かめの窓を開くだけで、送るのは窓の中のボタン
const PUBLISH = 'form button.btn-primary[popovertarget]'
const PUBLISH_YES = '.ask-cover:popover-open button[value=publish]'

/** 「公開する」を押し、確かめの窓で「公開する」と答えて、報告のページに着くまで待つ */
async function publishPost() {
  const asked = `document.querySelector(${JSON.stringify(PUBLISH_YES)}) !== null`
  await phone.tapWeb(PUBLISH)
  // 指が届かなかったとき（上の pressToSend の説明のとおり）だけ、もう1度押す。窓が開いているのに押すと、閉じてしまう
  if (!(await phone.until(asked, 10_000).catch(() => false))) await phone.tapWeb(PUBLISH)
  await phone.until(asked)
  return pressToSend(PUBLISH_YES, '/^\\/posts\\/(?!new)[^/]+$/.test(location.pathname)')
}

/** 違うパスワードを入れ、キーボードをどうにかしてから、ログインを1回押す。断られたら、指の動きの記録を返す */
async function pressSignIn(close, keyboard) {
  await open('/auth/signin')
  await phone.typeWeb('#signin-email', 'nobody@example.com')
  await phone.typeWeb('#signin-password', 'wrong-password')
  await recordTouches()
  await close()
  await phone.tapWeb('form .btn-primary', { keyboard })
  const answered = await phone.until('document.querySelector("form [role=alert]") !== null', 20_000).catch(() => false)
  const record = await touches()
  // 送ったことも見る。前の回の断りの文が残っていただけのときに、できたことにしない
  if (!answered || !record.includes('submit@')) throw new Error(record)
  return record
}

// 起動した直後の1回目だけ、指がボタンに届くまで4秒かかり（ふだんは1秒まで）、離す合図とほぼ同時に届いて「押した」と扱われないことがあった。
// 下の試しの前に、同じ操作を1度して iPhone を慣らす。うまくいかなくても先へ進む
const warmedUp = phone.dismissWindow().then(() => pressSignIn(async () => {}, true))
console.log(`慣らす | ${await warmedUp.catch((error) => `うまくいかなかった: ${error.message}`)}`)

await check('ログイン', async () => {
  await open('/auth/signin')
  await phone.typeWeb('#signin-email', 'admin@example.com')
  await phone.typeWeb('#signin-password', 'password123')
  // 1回で効くかは上で確かめている。ここで止まると、残りを何も試せないので、効かなければもう一度押す
  let taps = 0
  do await phone.tapWeb('form .btn-primary')
  while (++taps < 3 && !(await phone.until('document.querySelector(".site-nav")?.innerText.includes("マイページ")', 30_000).catch(() => false)))
  await phone.until('document.querySelector(".site-nav")?.innerText.includes("マイページ")', 1000)
  return `${taps}回押した`
})


// 調べるための記録（あとで外す）
const prisma = new PrismaClient()
const title = '戻る所の試し'
const year = new Date().getUTCFullYear() + 2
await prisma.activitySchedule.createMany({ data: Array.from({ length: 30 }, (_, index) => ({ title, content: '', date: new Date(Date.UTC(year, 0, 1 + index, 10)) })) })
const { id } = await prisma.activitySchedule.findFirstOrThrow({ where: { title }, orderBy: { date: 'desc' }, select: { id: true } })
const link = `main a[href="/activity-schedules/${id}"]`
const notes = async () => (await phone.run('return (window.places ?? []).join("\\n")')).split('\n').map((line) => `    ${line}`).join('\n')
const back = () => phone.run('history.back()')
/** Safari の「戻る」のボタン */
const button = async () => {
  await phone.native()
  const [found] = await phone.find("type == 'XCUIElementTypeButton' AND (name == 'BackButton' OR label IN {'Back', '戻る'})")
  await phone.tap(found)
  await phone.web()
}
for (const [name, variant, act, goBack] of [
  ['見るだけ', 'a', false, back],
  ['出欠を答える', 'a', true, back],
  ['出欠を答える・Safari のボタン', 'a', true, button],
  ['見るだけ・Safari のボタン', 'a', false, button],
  ['出欠を答える・戻し続ける', 'b', true, back],
  ['出欠を答える・戻し続ける・Safari のボタン', 'b', true, button],
]) {
  await check(`調べる: ${name}`, async () => {
    await open('/activity-schedules')
    await phone.run('window.variant = arguments[0]', variant)
    await phone.reveal(link)
    const before = await phone.run('return Math.round(scrollY)')
    await phone.tapWeb(link)
    await phone.until(`location.pathname === "/activity-schedules/${id}" && document.querySelector("main .att button") !== null`)
    await wait(1000)
    if (act) {
      const pressed = 'document.querySelector("main .att button[aria-pressed=true]")'
      const was = await phone.run(`return ${pressed}?.innerText ?? ""`)
      await phone.tapWeb('main .att button[aria-pressed=false]')
      await phone.until(`${pressed} && ${pressed}.innerText !== ${JSON.stringify(was)} && !${pressed}.disabled`)
      await wait(1000)
    }
    await goBack()
    await phone.until(`location.pathname === "/activity-schedules" && document.querySelector('${link}') !== null`)
    await wait(3000)
    const after = await phone.run('return Math.round(scrollY)')
    return `${before} → ${after}\n${await notes()}`
  })
}
// 使い方の目次で飛び、読み進めてから移って、戻る
for (const [name, goBack] of [['目次', back], ['目次・Safari のボタン', button]]) {
  await check(`調べる: ${name}`, async () => {
    await open('/guide')
    await phone.run('[...document.querySelectorAll("nav[aria-label=目次] a")].find((a) => a.innerText.includes("出欠を答える")).click()')
    await wait(1000)
    await phone.run('scrollBy(0, 700)')
    await wait(1000)
    const before = await phone.run('return Math.round(scrollY)')
    await phone.run('document.querySelector("footer a[href=\\"/terms\\"]").click()')
    await phone.until('location.pathname === "/terms" && document.querySelector("h1").innerText === "利用規約"')
    await wait(1000)
    await goBack()
    await wait(3000)
    const after = await phone.run('return Math.round(scrollY)')
    return `${before} → ${after}（${await phone.run('return location.pathname + " " + document.querySelector("h1").innerText')}）\n${await notes()}`
  })
}
await prisma.activitySchedule.deleteMany({ where: { title } })
await prisma.$disconnect()

const cancelled = phone.cancelledTaps()
// 呼んだカレンダーのアプリが前に出ていて切れなくても、結果は出す。合否は、試しの結果だけで決まる
await phone.close().catch((error) => console.log(`iPhone との接続を切れなかった: ${error.message}`))
console.log(`\n${results.filter(([ok]) => ok).length} / ${results.length} 件できた（iPhone が指を取り消して押し直した回数: ${cancelled}）`)
process.exit(results.every(([ok]) => ok) ? 0 : 1)
