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

// パスワードを入れたあと、キーボードをどう閉じても、ログインのボタンが1回で効くか
for (const [name, close, keyboard] of [
  ['キーボードを出したまま', async () => {}, true],
  ['「✓」でキーボードを閉じて', () => phone.closeKeyboard()],
  ['画面の側でキーボードを閉じて', () => phone.run('document.activeElement.blur()').then(() => wait(1500))],
]) {
  for (const round of [1, 2]) await check(`ログインを1回押す: ${name}（${round}）`, () => pressSignIn(close, keyboard))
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

await check('日程調整の表: 4けたの日付でも、9人まで横に送らずに見える', async () => {
  const prisma = new PrismaClient()
  const at = (time) => new Date(`${new Date().getUTCFullYear() + 1}-10-23T${time}:00.000Z`)
  const poll = await prisma.poll.create({
    data: { title: '9人の表', options: { create: [{ startsAt: at('13:00'), endsAt: at('17:00') }, { startsAt: at('18:00'), endsAt: at('21:00') }] } },
    select: { id: true, options: { select: { id: true } } },
  })
  for (let i = 1; i <= 9; i++) await prisma.pollGuest.create({ data: { pollId: poll.id, name: `見学${i}`, answers: { create: poll.options.map(({ id }) => ({ optionId: id, value: 'yes' })) } } })
  await prisma.$disconnect()
  await open(`/polls/${poll.id}`)
  await phone.reveal('.board-table')
  await phone.shot('poll-board')
  // この iPhone の画面は 402。多くの iPhone は 390 なので、その分を引いた幅にも収まるかを見る
  const [screen, seen, least] = (await phone.run(`
    const table = document.querySelector('.board-table')
    table.style.cssText = 'width:min-content;min-width:0'
    const least = table.getBoundingClientRect().width
    table.style.cssText = ''
    return [innerWidth, document.querySelector('.board-scroll').clientWidth, least].join()`)).split(',').map(Number)
  const place = `画面 ${screen}、見える幅 ${seen}、いちばん狭くした表 ${least}`
  if (!(least <= seen - (screen - 390))) throw new Error(place)
  return place
})

await check('予定を直す: 「消す」で終わりの時刻が空になる。選ぶ画面は開かず、そのまま更新できる', async () => {
  const prisma = new PrismaClient()
  const date = new Date(`${new Date().getUTCFullYear() + 1}-10-23T13:00:00.000Z`)
  const { id } = await prisma.activitySchedule.create({ data: { title: '終わりを消す', content: '', date, endsAt: new Date(date.getTime() + 4 * 3_600_000) }, select: { id: true } })
  await open(`/activity-schedules/${id}/edit`)
  const end = 'document.querySelector("input[name=endTime]")'
  const clear = '.clearable button'
  await phone.until(`${end}?.value === "17:00"`)
  // 画面の準備が終わるまでは、押しても何も起きない
  await phone.until(`Object.keys(document.querySelector(${JSON.stringify(clear)}) ?? {}).some((key) => key.startsWith("__reactProps"))`)
  await pressToSend(clear, `${end}.value === ""`)
  await phone.until(`document.querySelector(${JSON.stringify(clear)}) === null`, 10_000)
  // 選ぶ画面が開くと、欄に移って、今の時刻が入る
  await wait(1500)
  await phone.shot('clear-end')
  const state = await phone.run(`return [${end}.value, document.activeElement === ${end}, ${end}.validity.badInput].join()`)
  if (state !== ',false,false') throw new Error(`消したあとの欄（値, 欄にいるか, 正しくない入力か）: ${state}`)
  await pressToSend('form:has(#schedule-title) .btn-primary', `location.pathname === "/activity-schedules/${id}"`)
  const saved = await prisma.activitySchedule.findUniqueOrThrow({ where: { id }, select: { endsAt: true } })
  await prisma.$disconnect()
  if (saved.endsAt !== null) throw new Error(`終わりの時刻が残っている: ${saved.endsAt.toISOString()}`)
})

/** 新しい会話で、キーボードを出したまま頼む。1回で効くかは「ログイン」で確かめているので、ここでは効くまで押す */
async function askWithKeyboard(text) {
  await phone.run('sessionStorage.clear()')
  await open('/assistant')
  await phone.typeWeb('.chat-form textarea', text)
  for (let taps = 0; taps < 3 && (await phone.run('return document.querySelector(".chat-form textarea").value')) !== ''; taps++) {
    await phone.tapWeb('.chat-form button[type=submit]', { keyboard: true })
    await wait(2000)
  }
}

/** いちばん新しい部品が、キーボードに隠れていない範囲（visualViewport）に入っているか */
async function expectVisible(css) {
  const { top, bottom, from, to } = await phone.run(`
    const { top, bottom } = [...document.querySelectorAll('${css}')].at(-1).getBoundingClientRect(), { pageTop, height } = visualViewport
    const from = pageTop + document.documentElement.getBoundingClientRect().top
    return { top, bottom, from, to: from + height }`)
  const result = `${css} ${Math.round(top)}〜${Math.round(bottom)}、見える範囲 ${Math.round(from)}〜${Math.round(to)}`
  if (top < from || bottom > to) throw new Error(result)
  return result
}

const answered = () => phone.until('document.querySelector("[role=log]").innerText.includes("お手伝いします") && document.querySelector(".chat-status").innerText.trim() === ""', 60_000).then(() => wait(1500))

await check('AI: キーボードを出したまま頼んでも、答えが見える', async () => {
  await askWithKeyboard('こんにちは')
  await answered()
  await phone.shot('ai-reply')
  return expectVisible('.chat-reply')
})

// キーボードが閉じきる前に、頼んだ文を画面の上の外へ送っていた。すぐに答えが届くと、そのあとで直ることが多く、上の試しではまれにしか見つからない
await check('AI: キーボードを出したまま頼んで答えを待つ間、頼んだ文が見える', async () => {
  await askWithKeyboard('考えてから話して')
  await phone.until('visualViewport.height > innerHeight - 100', 10_000)
  await phone.shot('ai-waiting')
  const asked = await expectVisible('.chat-user')
  if (!(await phone.run('return document.querySelector(".chat-reply") === null'))) throw new Error('答えが先に届いた')
  await answered()
  return `${asked} → ${await expectVisible('.chat-reply')}`
})

await check('AI: 答えている間に次の頼みを書いても、書いている欄は動かない', async () => {
  await askWithKeyboard('ずっと話して')
  // 話し始める前に書き始める。画面が動いている間に欄を押すと、押す位置の測り方がずれ、ずれた値が次の試しにも残る
  await phone.reveal('.chat-form textarea')
  await phone.typeWeb('.chat-form textarea', '次は')
  if (await phone.run('return document.querySelector(".chat-reply") !== null')) throw new Error('書く前に話し始めた')
  await phone.openKeyboard()
  await phone.until('document.querySelector("[role=log]").innerText.includes("ずっと話します。")', 60_000)
  const written = () => phone.run('return document.querySelector("[role=log]").innerText.length')
  // iPhone の側から測ると、返事が1行増えた直後の一瞬だけ、増えたあとのページと、送る前の画面とで位置が計算され、
  // 画面では動いていない欄が、1行ぶん下に読めることがある。続けて2回、同じ所に読めた値を使う。本当に動いていれば、はじめの位置とは違う所に読める。
  // 使わなかった値も結果に出す。何度も出るようなら、本当にちらついているかもしれない
  const unsettled = []
  const settled = async (field) => {
    let place = await phone.rect(field)
    for (let i = 0; i < 5; i++) {
      const next = await phone.rect(field)
      if (next.y === place.y) return next
      unsettled.push(`${place.y}→${next.y}`)
      place = next
    }
    throw new Error(`欄が動き続けている（${unsettled.join('、')}）`)
  }
  // 画面の上から測った、欄の上端と下端・キーボードの上のバーの上端。人に見える位置で確かめるので、画面の中ではなく iPhone の側で測る
  const look = async () => {
    await phone.native()
    const [field] = await phone.find("type == 'XCUIElementTypeTextView' AND label == '頼みたいこと'")
    const [done] = await phone.find("type == 'XCUIElementTypeButton' AND name IN {'Done', '完了'}", { timeout: 0 })
    if (!field || !done) throw new Error(field ? 'キーボードが出ていない' : '欄が見えない')
    const { y, height } = await settled(field)
    const { y: edge } = await phone.rect(done)
    await phone.web()
    return { top: y, bottom: y + height, edge }
  }
  // キーボードが出てくる途中では、欄の位置が決まっていない
  await wait(1500)
  const from = await written()
  const places = []
  for (let i = 0; i < 6; i++) {
    places.push(await look())
    await wait(500)
  }
  await phone.shot('ai-writing')
  const added = (await written()) - from
  // 打ち切られると、理由を見せるために画面が動く
  if (await phone.run('return document.querySelector(".chat-form[data-busy]") === null')) throw new Error('測り終える前に、答えが終わった')
  const result = `欄の上端 ${places.map(({ top }) => top).join('→')}、下端 ${places[0].bottom}、キーボードの上端 ${places[0].edge}、増えた字 ${added}${unsettled.length > 0 ? `、読み直した値 ${unsettled.join('、')}` : ''}`
  // 1行は約25px。答えが3行より増えても、欄は動かない
  if (added < 100 || places.some(({ top, bottom, edge }) => top < 0 || bottom > edge || Math.abs(top - places[0].top) > 5)) throw new Error(result)
  return result
})

await check('AI: 写真を1枚', async () => {
  await open('/assistant')
  await pickFromLibrary(phone, '.chat-files input[accept="image/*"] + label', { name: 'ai-photo-1' })
  await phone.until('document.querySelectorAll(".chat-files img").length === 1', 60_000)
  await phone.shot('ai-photo-1')
})

await check('AI: 写真を続けて3枚', async () => {
  const before = await phone.run('return document.querySelectorAll(".chat-files img").length')
  await pickFromLibrary(phone, '.chat-files input[accept="image/*"] + label', { name: 'ai-photo-3', count: 3 })
  await phone.until(`document.querySelectorAll(".chat-files img").length === ${before + 3}`, 60_000)
  await phone.shot('ai-photo-3')
})

await check('AI: 動画を1本', async () => {
  await pickFromLibrary(phone, '.chat-files input[accept^="video/"] + label', { name: 'ai-video', kinds: ['Video'] })
  await phone.until('document.querySelector(".chat-files").innerText.includes("動画1")', 60_000)
  await phone.shot('ai-video')
})

await check('活動報告: 写真3枚と動画1本を付けて公開', async () => {
  await open('/posts/new')
  await phone.typeWeb('#post-title', 'iPhone の試し')
  await pickFromLibrary(phone, 'form input[accept="image/*"] + label', { name: 'post-photo', count: 3 })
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
  await pickFromLibrary(phone, 'form input[accept^="video/"] + label', { name: 'post-video', kinds: ['Video'] })
  await phone.until('document.querySelectorAll("input[type=hidden][name=videoUrls]").length === 1 && !document.querySelector("form button.btn-primary[popovertarget]").disabled', 60_000)
  const locks = await phone.run('return window.wakeLocks')
  await publishPost()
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

await check('日程調整: カレンダーを続けて押して作り、まとめて答える', async () => {
  await open('/polls/new')
  await phone.typeWeb('#poll-title', 'iPhone の試し')
  await phone.tapWeb('.time-choices.is-ranges .opt:nth-child(2)')
  // 今月だと、今日の 13:00 が入って、午後に流したときだけ「過ぎた日時は入れられません」と断られる
  await phone.tapWeb('.day-picker button[aria-label="次の月"]')
  await phone.tapWeb('.day-picker-week button[aria-label="土曜日をまとめて選ぶ"]')
  const count = () => phone.run('return document.querySelectorAll(".candidates-list li").length')
  const saturdays = await count()
  for (let i = 0; i < 3; i++) await phone.tapWeb('.day-picker .day:not(:disabled)[aria-pressed="false"]')
  // 「ほかの時間」を足すと、同じ日に2つずつ入る
  await phone.tapWeb('.time-add')
  await phone.shot('poll-new')
  await phone.tapWeb('.day-picker-week button[aria-label="土曜日をまとめて選ぶ"]')
  // 操作の道具が、返した値の一部（拡大率）を落とすことがあるので、1つの文字にして受け取る
  const measured = await phone.run(`
    const rows = [...document.querySelectorAll('.candidates-list li')]
    // 日付とボタンが、1行に収まっているか
    const box = (row, css) => row.querySelector(css).getBoundingClientRect()
    const wrapped = rows.filter((row) => box(row, '.btn:last-of-type').top > box(row, '.candidates-day').bottom).length
    // 足した時刻の欄と「外す」も、1行に収まっているか
    const typed = document.querySelector('.candidates > .time-range')
    const folded = box(typed, '.btn').top > box(typed, 'input').bottom ? 1 : 0
    return [rows.length, visualViewport.scale, wrapped, folded].join()`)
  const [total, scale, wrapped, folded] = measured.split(',').map(Number)
  const place = `土曜 ${saturdays}件、合わせて ${total}件、拡大 ${scale}倍、折り返した行 ${wrapped}、時刻の欄の折り返し ${folded}`
  if (saturdays < 1 || total !== saturdays * 2 + 3 || scale !== 1 || folded !== 0) throw new Error(place)
  await phone.tapWeb('form .btn-primary')
  await phone.until('/^\\/polls\\/(?!new)[^/]+$/.test(location.pathname)', 60_000)
  await wait(2000)
  await phone.shot('poll')
  await phone.tapWeb('.choose-all button')
  await phone.tapWeb('form .btn-primary')
  await phone.until('document.querySelector("main [role=status]")?.innerText.includes("保存しました")', 60_000)
  // 表に自分の名前が出て、押すと自分の回答を直す欄へ移る
  await phone.tapWeb('.board-person a')
  await wait(1000)
  await phone.shot('poll-answered')
  return place
})

// 画面のプログラムだけが届かない、サイトの手前の受け口。ページを開き直すと、届くようになる
let opened = 0
const asked = []
const doorway = createServer((req, res) => {
  if (req.headers['sec-fetch-dest'] === 'document' || req.headers.accept?.startsWith('text/html')) opened++
  if (/^\/_next\/static\/.*\.js/.test(req.url)) {
    if (opened < 2) return void req.socket.destroy()
    asked.push(req.url)
  }
  const inner = request({ host: 'localhost', port: 3000, path: req.url, method: req.method, headers: req.headers }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers)
    answer.pipe(res)
  })
  inner.on('error', () => res.destroy())
  req.pipe(inner)
}).listen(3100)
await check('プログラムを一度取りそこねても、「読み込み直す」で動くようになる', async () => {
  await phone.go('http://localhost:3100/guide')
  const note = 'getComputedStyle(document.querySelector(".slow-note") ?? document.head).visibility === "visible"'
  await phone.until(`document.querySelector(".slow-note") !== null && ${note}`, 60_000)
  await phone.shot('slow-note')
  await phone.tapWeb('.slow-note a')
  await phone.until('document.querySelector(".slow-note") === null && document.querySelector("main h1") !== null', 60_000)
  if (opened !== 2) throw new Error(`ページを開いた回数: ${opened}`)
  return `取り直しの印を付けて届いたプログラム: ${asked.filter((url) => url.includes('retry=')).length} / ${asked.length}`
})
doorway.closeAllConnections()
doorway.close()

await check('曲の投票: 曲名の候補を1回押すと、ほかの欄も入る', async () => {
  await open('/songs/new')
  await phone.typeWeb('#poll-title', 'iPhone の試し')
  await phone.tapWeb('form .btn-primary')
  await phone.until('/^\\/songs\\/(?!new)[^/]+$/.test(location.pathname)', 60_000)
  await wait(2000)
  await phone.typeWeb('#song-title', 'ほうかご')
  await phone.until('document.querySelectorAll(".song-title [role=option]").length > 0', 30_000)
  await wait(2000)
  await phone.shot('song-suggestions', { source: true })
  // 候補は、キーボードを出したまま押す。画面の中の部品を押す道具（tapWeb）は、先にキーボードを閉じる
  await phone.native()
  const [option] = await phone.find("label BEGINSWITH '放課後リフレイン'")
  if (!option) throw new Error('候補が、iPhone の画面に見えない')
  const { x, y, width, height } = await phone.rect(option)
  await phone.press(Math.round(x + width / 2), Math.round(y + height / 2), 100)
  await phone.web()
  await phone.until('document.querySelector("#song-title").value === "放課後リフレイン" && document.querySelector("[name=artist]").value === "架空バンド"')
  // 続けて動画を探す。終わると下に知らせが出て、「候補に足す」がずれる
  await phone.until('!document.querySelector(".song-url button").disabled', 30_000)
  await phone.shot('song-picked')
  await phone.tapWeb('#add-song form .btn:not(.btn-small)[type=submit]')
  await phone.until('document.querySelector("#add-song [role=status]")?.innerText.trim()', 30_000)
})

await check('曲の投票: 削除のボタンが、指を置く長さによらず効く', async () => {
  const seen = []
  for (const ms of [80, 300, 600, 1000]) {
    await phone.run('getSelection().removeAllRanges()')
    await phone.reveal('.entry-footer button.danger')
    await recordTouches()
    await phone.native()
    const [remove] = await phone.find("type == 'XCUIElementTypeButton' AND label == 'この投票を削除'")
    const { x, y, width, height } = await phone.rect(remove)
    await phone.press(Math.round(x + width / 2), Math.round(y + height / 2), ms)
    await phone.web()
    // GitHub の Mac が遅いと、押した合図（click）は、指を離して数秒たってから届く。決まった時間では待たない
    const asked = await phone.until('document.querySelector(".ask-cover:popover-open") !== null', 20_000).catch(() => false)
    await phone.shot(`song-delete-${ms}`)
    if (asked) await phone.tapWeb('.ask-cover:popover-open .btn:last-child')
    const line = `${ms}ミリ秒: 確認が${asked ? '出た' : '出ない'}、選ばれた文字「${await phone.run('return getSelection().toString()')}」、${await touches()}`
    seen.push(line)
    if (!asked) throw new Error(seen.join('\n  '))
  }
  await phone.tapWeb('.entry-footer button.danger')
  await phone.tapWeb('.ask-cover:popover-open .btn-primary')
  await phone.until('location.pathname === "/songs"', 60_000)
  return seen.join('\n  ')
})

await check('予定: キーボードの改行では登録されない。日時を選んで登録し、カレンダーに入れて、削除する', async () => {
  await open('/activity-schedules/new')
  await phone.typeWeb('#schedule-title', 'iPhone の試し\n')
  await wait(3000)
  if ((await phone.run('return location.pathname')) !== '/activity-schedules/new') throw new Error('キーボードの改行で、フォームが送られた')
  // 日時の欄は、開いて「✓」で閉じるだけで今の時刻が入る（閉じるボタンの名前は、キーボードと同じ）
  await phone.tapWeb('#schedule-date', { native: true })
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
  await phone.tapWeb('a[href^="/api/schedule/ics"]', { native: true })
  await wait(5000)
  await phone.shot('ics', { source: true })
  await pressIfShown(['Cancel', 'Close', 'Done', 'キャンセル', '閉じる'], 2000)
  await open(await phone.run('return location.pathname'))
  await phone.tapWeb('form button.danger')
  await phone.tapWeb('.ask-cover:popover-open .btn-primary')
  await phone.until('location.pathname === "/activity-schedules"', 60_000)
  return `日時は ${date}`
})

await check('練習: 一覧の下のほうから開き、出欠を答えて「戻る」と、見ていた所に戻る', async () => {
  const prisma = new PrismaClient()
  const title = '戻る所の試し'
  const year = new Date().getUTCFullYear() + 2
  await prisma.activitySchedule.createMany({ data: Array.from({ length: 30 }, (_, index) => ({ title, content: '', date: new Date(Date.UTC(year, 0, 1 + index, 10)) })) })
  const { id } = await prisma.activitySchedule.findFirstOrThrow({ where: { title }, orderBy: { date: 'desc' }, select: { id: true } })
  try {
    const link = `main a[href="/activity-schedules/${id}"]`
    const answer = async (buttons) => {
      const now = `document.querySelector('${buttons}[aria-pressed=true]')`
      const was = await phone.run(`return ${now}?.value`)
      await phone.tapWeb(`${buttons}[aria-pressed=false]`)
      await phone.until(`${now} && ${now}.value !== ${JSON.stringify(was)} && !${now}.disabled`)
    }
    const place = async () => (await phone.run(`return [scrollY, document.querySelector('${link}').getBoundingClientRect().top, innerHeight].map(Math.round).join()`)).split(',').map(Number)
    const notes = []
    // 出欠を答えると Next が履歴を書き直す。Safari は、書き直した履歴を別の印（Navigation API の key）に変えることがあるので、開く前に一覧でも答えた場合も見る
    for (const inList of [false, true]) {
      await open('/activity-schedules')
      await phone.reveal(link)
      if (inList) await answer(`main li:has(a[href="/activity-schedules/${id}"]) .att button`)
      const [before] = await place()
      await phone.tapWeb(link)
      await phone.until(`location.pathname === "/activity-schedules/${id}" && document.querySelector("main .att button") !== null`)
      const length = await phone.run('return Math.round(document.documentElement.scrollHeight)')
      await answer('main .att button')
      await phone.run('history.back()')
      await phone.until(`location.pathname === "/activity-schedules" && document.querySelector('${link}') !== null`)
      await wait(1500)
      const [after, top, height] = await place()
      const note = `${inList ? '一覧でも答えて: ' : ''}位置 ${before} → ${after}、開いたページの長さ ${length}、行 ${top}（画面 ${height}）`
      // 開いたページのほうが長いと、Safari が戻すだけで行が画面に入ってしまい、確かめたことにならない
      if (length > before) throw new Error(`一覧が短くて確かめられない: ${note}`)
      if (top < 0 || top > height) throw new Error(note)
      notes.push(note)
    }
    return notes.join('。')
  } finally {
    await prisma.activitySchedule.deleteMany({ where: { title } })
    await prisma.$disconnect()
  }
})

await check('使い方: 目次で飛んで読み進め、別のページから「戻る」と、見ていた所に戻る', async () => {
  await open('/guide')
  await phone.tapWeb('nav[aria-label=目次] a[href="#attendance"]')
  await phone.until('location.hash === "#attendance"')
  await wait(1000)
  await phone.run('scrollBy(0, 700)')
  await wait(1000)
  const place = () => phone.run('return Math.round(scrollY)')
  const before = await place()
  await phone.run('document.querySelector("footer a[href=\\"/terms\\"]").click()')
  await phone.until('document.querySelector("h1").innerText === "利用規約"')
  await wait(1000)
  await phone.run('history.back()')
  await phone.until('document.querySelector("h1").innerText === "使い方"')
  await wait(1500)
  const [after, hash] = [await place(), await phone.run('return location.hash')]
  const note = `位置 ${before} → ${after}（${hash}）`
  if (Math.abs(after - before) > 2) throw new Error(note)
  return note
})

await check('YouTube の動画を1回押して再生', async () => {
  await open('/posts/new')
  await phone.typeWeb('#post-title', 'YouTube の試し')
  await phone.typeWeb('[name=youtubeUrls]', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ')
  await publishPost()
  await wait(2000)
  await phone.tapWeb('.media-box .play')
  await phone.until('document.querySelector(".media-box iframe") !== null')
  await wait(10_000)
  // 中の様子は、サイトからは見えない。写真で確かめる
  await phone.shot('youtube')
})

// サイト全体の動画の送り先が変わるので、動画を使うほかの試しのあとに流す
await check('YouTube につないで動画を付けると、Safari が動画から写真を取り、サムネになる', async () => {
  await open('/posts/videos')
  await phone.tapWeb('form .btn-primary')
  await phone.until('document.querySelector("main").innerText.includes("YouTube とつなぎました")', 60_000)
  await open('/posts/new')
  await phone.typeWeb('#post-title', 'サムネの試し')
  await pickFromLibrary(phone, 'form input[accept^="video/"] + label', { name: 'thumbnail-video', kinds: ['Video'] })
  await phone.until('document.querySelectorAll("input[type=hidden][name=youtubeUrls]").length === 1 && !document.querySelector("form button.btn-primary[popovertarget]").disabled', 120_000)
  await publishPost()
  await open('/posts/videos')
  await open(await phone.until('document.querySelector(".video-list a[href^=\\"/posts/videos/\\"]")?.getAttribute("href")', 30_000))
  await phone.until('document.querySelector(".thumbnail-now")?.naturalWidth === 1920', 60_000)
  await phone.shot('thumbnail')
  // YouTube のコマから取ると3枚。Safari が動画から取れていれば6枚になる
  const count = await phone.run('return document.querySelectorAll(".photo-choice").length')
  if (count !== 6) throw new Error(`写真が${count}枚`)
  await phone.tapWeb('.photo-choices li:nth-child(2) button')
  await phone.until('document.querySelector("main").innerText.includes("変えました")', 60_000)
})

await check('保存してある動画を YouTube へ移して「すべて付ける」を押すと、Safari が元の動画から写真を取る', async () => {
  // 確認の窓の中の「はい」（閉じていてもページにある）を拾わないように、送信ではないボタンだけを見る
  const start = 'main button[type="button"].btn-primary'
  const startIs = (name) => `document.querySelector(${JSON.stringify(start)})?.innerText.startsWith("${name}")`
  await open('/posts/videos')
  await phone.until(startIs('すべて移す'))
  await phone.tapWeb(start)
  // 移し終わったかは、画面が20秒ごとに確かめる
  await phone.until(startIs('すべて付ける'), 90_000)
  await phone.tapWeb(start)
  await phone.until('document.querySelector("main").innerText.includes("付けました")', 60_000)
  await open(await phone.until('document.querySelector(".video-list a[aria-label=\\"iPhone の試し のサムネを変える\\"]")?.getAttribute("href")', 30_000))
  await phone.until('document.querySelector(".thumbnail-now")?.naturalWidth === 1920', 60_000)
  const count = await phone.run('return document.querySelectorAll(".photo-choice").length')
  if (count !== 6) throw new Error(`写真が${count}枚`)
})

// 登録の確認が出るところは、本物の iPhone でしか確かめられない。シミュレータでは、カレンダーのアプリは、呼ばれてもすぐには開かない。
// ここでは、iPhone がこのリンクをカレンダーのアプリに渡したことを、iPhone の記録で確かめる。
// いちばん最後に流す: 呼ばれたアプリが、数分おくれて前に出ることがある（「位置情報を使ってよいか」の確認の窓つき）。
// あとに試しが残っていると、Safari を操作できずに、続けて落ちる
await check('マイページのボタンを押すと、iPhone がカレンダーのアプリを呼ぶ', async () => {
  await open('/profile')
  await phone.tapWeb('a[href^="webcal:"]')
  await wait(5000)
  await phone.shot('calendar')
  const log = execFileSync('xcrun', ['simctl', 'spawn', udid, 'log', 'show', '--last', '2m', '--style', 'compact', '--info', '--predicate', 'eventMessage CONTAINS "webcal:"'], { encoding: 'utf8', timeout: 180_000, maxBuffer: 1 << 26 })
  const asked = log.split('\n').some((line) => /request to open "com\.apple\.mobilecal"/.test(line) && line.includes('MobileSafari'))
  // 記録には登録の URL が入っていることがある。失敗の知らせに中身を書かない
  if (!asked) throw new Error('カレンダーのアプリが呼ばれていない')
})

const cancelled = phone.cancelledTaps()
// 呼んだカレンダーのアプリが前に出ていて切れなくても、結果は出す。合否は、試しの結果だけで決まる
await phone.close().catch((error) => console.log(`iPhone との接続を切れなかった: ${error.message}`))
console.log(`\n${results.filter(([ok]) => ok).length} / ${results.length} 件できた（iPhone が指を取り消して押し直した回数: ${cancelled}）`)
process.exit(results.every(([ok]) => ok) ? 0 : 1)
