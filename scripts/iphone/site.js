// iPhone のシミュレータの Safari で、このサイト（http://localhost:3000）を動かして確かめる。
// 使い方: node scripts/iphone/site.js <シミュレータの番号> <写真を置く場所>（先に npm run dev:seed でデータを入れ、サイトを起動しておく）
import net from 'node:net'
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
  while (++taps < 3 && !(await phone.until('document.querySelector(".site-nav")?.innerText.includes("マイページ")', 30_000).catch(() => false)))
  await phone.until('document.querySelector(".site-nav")?.innerText.includes("マイページ")', 1000)
  return `${taps}回押した`
})

await check('AI: キーボードを出したまま頼んでも、答えが見える', async () => {
  await open('/assistant')
  await phone.typeWeb('.chat-form textarea', 'こんにちは')
  await phone.tapWeb('.chat-form button[type=submit]', { keyboard: true })
  await phone.until('document.querySelector("[role=log]").innerText.includes("お手伝いします") && document.querySelector(".chat-status").innerText.trim() === ""', 60_000)
  await wait(1500)
  await phone.shot('ai-reply')
  // キーボードに隠れていない範囲（visualViewport）に、答えが入っているか
  const { top, bottom, from, to } = await phone.run(`
    const reply = [...document.querySelectorAll('.chat-reply')].at(-1).getBoundingClientRect()
    return { top: reply.top, bottom: reply.bottom, from: visualViewport.offsetTop, to: visualViewport.offsetTop + visualViewport.height }`)
  const place = `答え ${Math.round(top)}〜${Math.round(bottom)}、見える範囲 ${Math.round(from)}〜${Math.round(to)}`
  if (top < from || bottom > to) throw new Error(place)
  return place
})

await check('AI: 写真を1枚', async () => {
  await open('/assistant')
  await pickFromLibrary(phone, '.chat-files input[accept="image/*"]', { name: 'ai-photo-1' })
  await phone.until('document.querySelectorAll(".chat-files img").length === 1', 60_000)
  await phone.shot('ai-photo-1')
})

await check('AI: 写真を続けて3枚', async () => {
  const before = await phone.run('return document.querySelectorAll(".chat-files img").length')
  await pickFromLibrary(phone, '.chat-files input[accept="image/*"]', { name: 'ai-photo-3', count: 3 })
  await phone.until(`document.querySelectorAll(".chat-files img").length === ${before + 3}`, 60_000)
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
  // 動画を送っている間に画面が消えないように頼む。Safari が断らないかを控える。
  // navigator.wakeLock そのものを書き換えると、選ぶ画面を開いている間に Safari が作り直して、控えが途切れることがある
  await phone.run(`
    window.wakeLocks = []
    const { request } = WakeLock.prototype
    WakeLock.prototype.request = function (type) {
      const asked = performance.now()
      const lock = { result: '返事なし', page: document.visibilityState, held: null }
      window.wakeLocks.push(lock)
      const reply = request.call(this, type)
      reply.then(
        (sentinel) => {
          lock.result = '通った'
          sentinel.addEventListener('release', () => (lock.held = Math.round(performance.now() - asked)))
        },
        (error) => (lock.result = error.name)
      )
      return reply
    }
    return true`)
  await pickFromLibrary(phone, 'form input[accept^="video/"]', { name: 'post-video', kinds: ['Video'] })
  await phone.until('document.querySelectorAll("input[type=hidden][name=videoUrls]").length === 1 && !document.querySelector("button[value=publish]").disabled', 60_000)
  const locks = await phone.run('return window.wakeLocks')
  await phone.tapWeb('button[value=publish]')
  await phone.until('/^\\/posts\\/(?!new)[^/]+$/.test(location.pathname)', 60_000)
  await wait(3000)
  await phone.shot('post')
  // 1回目は選ぶ画面を開くとき、2回目が送っている間の分
  const note = `画面を消さない頼み: ${locks.map(({ result, page, held }) => `${result}（${page}、${held ?? '-'}ミリ秒）`).join('、')}`
  if (locks.length < 2 || locks.some((lock) => lock.result !== '通った')) throw new Error(note)
  return note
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

/** 押したリンクから、カレンダーの登録の確認が出るまで進める。出ている文字を返す */
async function openSubscribe(css, name) {
  await phone.tapWeb(css)
  // Safari の「開きますか」のあとに、カレンダーの登録の確認が出る
  await pressIfShown(['Open', 'Allow', '開く', '許可'], 5000)
  await wait(3000)
  await phone.shot(name, { source: true })
  await phone.native()
  const found = await phone.find("label CONTAINS[c] 'subscri' OR label CONTAINS '照会'", { timeout: 15_000 })
  return [...new Set(await Promise.all(found.slice(0, 8).map(phone.label)))].join(' / ')
}

await check('マイページから、予定をカレンダーに登録する確認が出る', async () => {
  await open('/profile')
  try {
    const labels = await openSubscribe('a[href^="webcal:"]', 'calendar')
    if (!labels) throw new Error('登録の確認が出ない')
    return labels.slice(0, 200)
  } finally {
    await pressIfShown(['Cancel', 'キャンセル'], 2000).catch(() => {})
    await phone.backToSafari()
  }
})

// URL を知っている人は予定を読めるので、iPhone がはじめの通信から暗号化するかを確かめる（通信の1バイト目が 0x16 なら暗号化）
await check('カレンダーの登録は、暗号化した通信から始まる', async () => {
  const seen = []
  // webcal の通信。平文でやり直していないかも見るため、1回目だけでなく全部を残す
  const webcal = []
  let scheme = ''
  const server = net.createServer((socket) => {
    socket.on('error', () => {})
    socket.once('data', (data) => {
      const encrypted = data[0] === 0x16
      seen.push(`${scheme} ${encrypted ? '暗号化' : data.toString('latin1').split('\r\n')[0].slice(0, 40)}`)
      if (scheme === 'webcal') webcal.push(encrypted)
      socket.destroy()
    })
  })
  // 空いている番号を使う
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, resolve))
  const { port } = server.address()
  try {
    for (scheme of ['webcal', 'webcals']) {
      await open('/profile')
      await phone.run(`document.querySelector('main').insertAdjacentHTML('afterbegin', '<a id="try-calendar" href="${scheme}://localhost:${port}/try.ics">試し</a>')`)
      const labels = await openSubscribe('#try-calendar', scheme).catch((error) => error.message)
      seen.push(`${scheme} の確認: ${labels.slice(0, 80) || '出ない'}`)
      await pressIfShown(['Subscribe', '照会'], 3000).catch(() => {})
      await wait(8000)
      await phone.shot(`${scheme}-after`, { source: true })
      await pressIfShown(['Cancel', 'OK', 'キャンセル'], 2000).catch(() => {})
      await phone.backToSafari()
    }
  } finally {
    server.close()
  }
  if (webcal.length === 0 || webcal.includes(false)) throw new Error(seen.join(' / '))
  return seen.join(' / ')
})

await check('日程調整: カレンダーを続けて押して作り、まとめて答える', async () => {
  await open('/polls/new')
  await phone.typeWeb('#poll-title', 'iPhone の試し')
  await phone.tapWeb('.day-picker-week button[aria-label="土曜日をまとめて選ぶ"]')
  const count = () => phone.run('return document.querySelectorAll(".candidates-list li").length')
  const saturdays = await count()
  for (let i = 0; i < 3; i++) await phone.tapWeb('.day-picker .day:not(:disabled)[aria-pressed="false"]')
  await phone.shot('poll-new')
  // 操作の道具が、返した値の一部（拡大率）を落とすことがあるので、1つの文字にして受け取る
  const measured = await phone.run(`
    const rows = [...document.querySelectorAll('.candidates-list li')]
    // 日付とボタンが、1行に収まっているか
    const box = (row, css) => row.querySelector(css).getBoundingClientRect()
    const wrapped = rows.filter((row) => box(row, '.btn:last-of-type').top > box(row, '.candidates-day').bottom).length
    return [rows.length, visualViewport.scale, wrapped].join()`)
  const [total, scale, wrapped] = measured.split(',').map(Number)
  const place = `土曜 ${saturdays}件、合わせて ${total}件、拡大 ${scale}倍、折り返した行 ${wrapped}`
  if (saturdays < 1 || total !== saturdays + 3 || scale !== 1) throw new Error(place)
  await phone.tapWeb('form .btn-primary')
  await phone.until('/^\\/polls\\/(?!new)[^/]+$/.test(location.pathname)', 60_000)
  await wait(2000)
  await phone.shot('poll')
  await phone.tapWeb('.choose-all button')
  await phone.tapWeb('form .btn-primary')
  await phone.until('document.querySelector("main [role=status]")?.innerText.includes("保存しました")', 60_000)
  await phone.tapWeb('.tally-day')
  await wait(1000)
  await phone.shot('poll-answered')
  return place
})

await check('予定: キーボードの改行では登録されない。日時を選んで登録し、カレンダーに入れて、削除する', async () => {
  await open('/activity-schedules/new')
  await phone.typeWeb('#schedule-title', 'iPhone の試し\n')
  await wait(3000)
  if ((await phone.run('return location.pathname')) !== '/activity-schedules/new') throw new Error('キーボードの改行で、フォームが送られた')
  // 日時の欄は、開いて「✓」で閉じるだけで今の時刻が入る（閉じるボタンの名前は、キーボードと同じ）
  await phone.tapWeb('#schedule-date')
  await wait(2000)
  await phone.shot('schedule-date', { source: true })
  await phone.closeKeyboard()
  const date = await phone.until('document.querySelector("#schedule-date").value')
  // 始まった予定には、カレンダーのリンクが出ない。1年先にする
  await phone.run(`
    const input = document.querySelector('#schedule-date')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, input.value.replace(/^\\d+/, (year) => Number(year) + 1))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return input.value`)
  await phone.tapWeb('form .btn-primary')
  await phone.until('/^\\/activity-schedules\\/(?!new)[^/]+$/.test(location.pathname)', 60_000)
  await wait(2000)
  await phone.shot('schedule')
  await phone.tapWeb('a[href^="/api/schedule/ics"]')
  await wait(5000)
  await phone.shot('ics', { source: true })
  await pressIfShown(['Cancel', 'Close', 'Done', 'キャンセル', '閉じる'], 2000)
  await open(await phone.run('return location.pathname'))
  // 「削除しますか」の確認は、iPhone の側の画面に出る
  await phone.tapWeb('form button.danger')
  if (!(await pressIfShown(['OK'], 10_000))) throw new Error('削除の確認が出ない')
  await phone.until('location.pathname === "/schedule"', 60_000)
  return `日時は ${date}`
})

await check('YouTube の動画を1回押して再生', async () => {
  await open('/posts/new')
  await phone.typeWeb('#post-title', 'YouTube の試し')
  await phone.typeWeb('[name=youtubeUrls]', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ')
  await phone.tapWeb('button[value=publish]')
  await phone.until('/^\\/posts\\/(?!new)[^/]+$/.test(location.pathname)', 60_000)
  await wait(2000)
  await phone.tapWeb('.media-box .play')
  await phone.until('document.querySelector(".media-box iframe") !== null')
  await wait(10_000)
  // 中の様子は、サイトからは見えない。写真で確かめる
  await phone.shot('youtube')
})

await phone.close()
console.log(`\n${results.filter(([ok]) => ok).length} / ${results.length} 件できた`)
process.exit(results.every(([ok]) => ok) ? 0 : 1)
