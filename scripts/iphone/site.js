// iPhone のシミュレータの Safari で、このサイト（http://localhost:3000）を動かして確かめる。
// 使い方: node scripts/iphone/site.js <シミュレータの番号> <写真を置く場所>（先に npm run dev:seed でデータを入れ、サイトを起動しておく）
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
    await dismissPasswordPrompt(0)
    const note = await run()
    results.push([true, name, note ?? ''])
  } catch (error) {
    results.push([false, name, error.message])
    await phone.shot('error', { source: true }).catch(() => {})
    await closePicker(phone).catch(() => {})
  }
  console.log(results.at(-1).join(' | '))
}

async function open(path) {
  await phone.web()
  await phone.go(SITE + path)
  // 遅い Mac では、前の画面のまま次へ進んでしまうことがある。移ったことと、画面の部品が動きだしたこと（React の印が付く）を待つ
  await phone.until(
    `location.pathname === ${JSON.stringify(path)} && document.readyState === "complete" && [...document.querySelectorAll("main *")].some((node) => Object.keys(node).some((key) => key.startsWith("__reactProps")))`,
    120_000
  )
  await wait(2000)
}

/** iPhone 側の画面で、名前の合うボタンがあれば押す */
async function pressIfShown(labels, timeout) {
  await phone.native()
  const [button] = await phone.find(`type == 'XCUIElementTypeButton' AND label IN {${labels.map((label) => `'${label}'`).join(', ')}}`, { timeout })
  if (button) await phone.tap(button)
  await phone.web()
  return Boolean(button)
}

/** 「パスワードを保存しますか」を閉じる。遅れて出てきて、画面をふさぐことがある */
const dismissPasswordPrompt = (timeout) => pressIfShown(['Not Now', '今はしない'], timeout)

/** 指が触れてから、押したことになるまでの動きを記録する */
const recordTouches = () =>
  phone.run(`window.touches = []; const from = performance.now()
    for (const type of ['touchstart', 'touchend', 'touchcancel', 'mousemove', 'mousedown', 'click', 'submit', 'focusin', 'focusout', 'scroll', 'invalid'])
      addEventListener(type, (event) => window.touches.push(type + '@' + Math.round(performance.now() - from) + (event.target.id ? '#' + event.target.id : ':' + (event.target.tagName || 'page'))), { capture: true, passive: true })`)
const touches = () => phone.run('return window.touches.filter((touch, i, all) => touch.split("@")[0] !== all[i - 1]?.split("@")[0]).slice(-14).join(" ")')

// パスワードを入れたあと、キーボードをどう閉じても、ログインのボタンが1回で効くか。違うパスワードで試す
for (const [name, close, keyboard] of [
  ['キーボードを出したまま', async () => {}, true],
  ['「✓」でキーボードを閉じて', () => phone.closeKeyboard()],
  ['画面の側でキーボードを閉じて', () => phone.run('document.activeElement.blur()').then(() => wait(1500))],
]) {
  for (const round of [1, 2]) {
    await check(`ログインを1回押す: ${name}（${round}）`, async () => {
      await open('/auth/signin')
      await phone.typeWeb('#signin-email', 'nobody@example.com')
      await phone.typeWeb('#signin-password', 'wrong-password')
      await recordTouches()
      await close()
      await phone.tapWeb('form .btn-primary', { keyboard })
      const answered = await phone.until('document.querySelector("form [role=alert]") !== null', 20_000).catch(() => false)
      if (!answered) throw new Error(await touches())
      return touches()
    })
  }
}

await check('ログイン', async () => {
  await open('/auth/signin')
  await phone.typeWeb('#signin-email', 'admin@example.com')
  await phone.typeWeb('#signin-password', 'password123')
  // 1回で効くかは上で確かめている。ここで止まると、残りを何も試せないので、効かなければもう一度押す
  let taps = 0
  do await phone.tapWeb('form .btn-primary')
  while (++taps < 3 && !(await phone.until('document.body.innerText.includes("ログアウト")', 30_000).catch(() => false)))
  await phone.until('document.body.innerText.includes("ログアウト")', 1000)
  await dismissPasswordPrompt(40_000)
  return `${taps}回押した`
})

await check('AI: 写真を1枚', async () => {
  await open('/assistant')
  await pickFromLibrary(phone, '.chat-files input[accept="image/*"]', { name: 'ai-photo-1' })
  await phone.until('document.querySelectorAll(".chat-files img").length === 1', 60_000)
  await phone.shot('ai-photo-1')
})

await check('AI: 写真を続けて3枚', async () => {
  await pickFromLibrary(phone, '.chat-files input[accept="image/*"]', { name: 'ai-photo-3', count: 3 })
  await phone.until('document.querySelectorAll(".chat-files img").length === 4', 60_000)
  await phone.shot('ai-photo-3')
})

await check('AI: 動画を1本', async () => {
  await pickFromLibrary(phone, '.chat-files input[accept^="video/"]', { name: 'ai-video', kinds: ['Video'] })
  await phone.until('document.querySelector(".chat-files").innerText.includes("動画1")', 60_000)
  await phone.shot('ai-video')
})

await check('活動報告: 写真3枚と動画1本を付けて公開', async () => {
  await open('/posts/new')
  await phone.typeWeb('#post-title', 'iPhone の試し')
  await pickFromLibrary(phone, 'form input[accept="image/*"]', { name: 'post-photo', count: 3 })
  await phone.until('document.querySelectorAll("input[type=hidden][name=images]").length === 3', 60_000)
  await pickFromLibrary(phone, 'form input[accept^="video/"]', { name: 'post-video', kinds: ['Video'] })
  await phone.until('document.querySelectorAll("input[type=hidden][name=videoUrls]").length === 1 && !document.querySelector("button[value=publish]").disabled', 60_000)
  await phone.tapWeb('button[value=publish]')
  await phone.until('/^\\/posts\\/(?!new)[^/]+$/.test(location.pathname)', 60_000)
  await wait(3000)
  await phone.shot('post')
})

await check('活動報告: 動画を1回押して再生', async () => {
  await phone.tapWeb('.media-box .play')
  const time = await phone.until('document.querySelector("video")?.currentTime > 0.2 && document.querySelector("video").currentTime', 30_000)
  return `${time}秒まで進んだ`
})

await check('アイコンの写真を変える', async () => {
  await open('/profile')
  await pickFromLibrary(phone, { text: '写真を選ぶ' }, { name: 'avatar', single: true })
  await phone.until('document.querySelector("img.avatar[width=\\"72\\"]")', 60_000)
  await phone.shot('avatar')
})

await phone.close()
console.log(`\n${results.filter(([ok]) => ok).length} / ${results.length} 件できた`)
process.exit(results.every(([ok]) => ok) ? 0 : 1)
