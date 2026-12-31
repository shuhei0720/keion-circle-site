// iPhone シミュレータの Safari を、Appium（http://localhost:4723）を通して動かす。
// 画面の中（web）と、写真を選ぶ画面のような iPhone 側の画面（native）を行き来する。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const APPIUM = 'http://localhost:4723'
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Safari につなぐのを待つ長さ。Appium の側（iphone.yml の --keep-alive-timeout）は、これより長くしてある */
const CONNECT_TIMEOUT = 20 * 60_000
/** 画面の中への問いかけの返事を待つ長さ。返事はふつう1秒以内、GitHub の遅い Mac でも十数秒で来る */
const ANSWER_TIMEOUT = 60_000
const NO_ANSWER = 'NO_ANSWER'

/**
 * 置いた指がどうなったかを、画面の中に残す（down: 置いた / up: 離した / cancelled: iPhone が取り消した / clicked: 押したことになった）。
 * 押したことになったあとは、ほかの合図が来ても変えない
 */
const WATCH_FINGER = `
  window.finger = 'none'
  if (!window.fingerWatched) {
    window.fingerWatched = true
    for (const [type, state] of [['touchstart', 'down'], ['touchend', 'up'], ['touchcancel', 'cancelled'], ['click', 'clicked']])
      addEventListener(type, () => { if (window.finger !== 'clicked') window.finger = state }, { capture: true, passive: true })
  }`

/** fetch は5分で待つのをやめる。初めてつなぐときは、iPhone に入れる部品を作るのに5分より長くかかることがある */
function send(method, url, body, timeout = 120_000) {
  return new Promise((resolve, reject) => {
    const request = http.request(`${APPIUM}${url}`, { method, timeout, headers: { 'content-type': 'application/json' } }, async (response) => {
      try {
        const chunks = []
        for await (const chunk of response) chunks.push(chunk)
        const { value } = JSON.parse(Buffer.concat(chunks).toString())
        if (response.statusCode === 200) resolve(value)
        else reject(new Error(`${method} ${url.replace(/[0-9a-f-]{36}/, '…')}: ${value?.message ?? response.statusCode}`))
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', reject)
    request.on('timeout', () => request.destroy(Object.assign(new Error(`${method} ${url}: 応答が無い`), { code: NO_ANSWER })))
    request.end(body && JSON.stringify(body))
  })
}

/** Safari につなぐ。GitHub の Mac は遅いときがあり、1度目に間に合わないことがあるので、もう1度だけ試す */
async function connect(options) {
  try {
    return await send('POST', '/session', options, CONNECT_TIMEOUT)
  } catch (error) {
    // 待ちきれなかったときは、Appium の中で1度目がまだ続いている。つなぎ直すと、iPhone の取り合いになって落ちる
    if (error.code === NO_ANSWER) throw error
    console.log(`つなぎ直す: ${error.message}`)
    return send('POST', '/session', options, CONNECT_TIMEOUT)
  }
}

/**
 * @param {string} out 画面の写真と、画面の部品の一覧を置く場所
 * @param {object} more つなぐときの設定に足すもの（iPhone の言葉など）
 */
export async function openSafari(udid, out, more = {}) {
  fs.mkdirSync(out, { recursive: true })
  const { sessionId } = await connect({
    capabilities: {
      alwaysMatch: {
        platformName: 'iOS',
        browserName: 'Safari',
        'appium:automationName': 'XCUITest',
        'appium:udid': udid,
        'appium:newCommandTimeout': 600,
        'appium:simulatorStartupTimeout': 600_000,
        'appium:wdaLaunchTimeout': 600_000,
        'appium:wdaConnectionTimeout': 600_000,
        'appium:webviewConnectTimeout': 60_000,
        // 画面の中の部品も、指で押したときと同じ押し方をする（そうしないと、ファイルを選ぶ画面が開かない）
        'appium:nativeWebTap': true,
        // 「パスワードを保存しますか」「推測されやすいパスワードです」の窓を出さない。遅れて出て、試しの途中の画面をふさぐ
        'appium:autoFillPasswords': false,
        // 題名の波が動いていると、GitHub の Mac のシミュレータでは1回の操作が平均3.7秒から9〜13秒に延び、1分を超えて失敗することがあった
        'appium:reduceMotion': true,
        // 押す前後に、画面の動きが止まるのを待つ長さ（秒。既定は10）。まれに、止まっていても「止まった」と伝わらなくなり、
        // 押すたびに20秒かかって60分の制限を超えた。画面が出るのを待つのは、試しの側で行っている
        'appium:waitForIdleTimeout': 2,
        ...more,
      },
    },
  })
  const base = `/session/${sessionId}`
  const post = (url, body = {}, timeout) => send('POST', base + url, body, timeout)
  const get = (url) => send('GET', base + url)
  /** 画面の中の部品を押す。iPhone 側の窓がふさいでいて届かなければ、閉じてからもう1度押す */
  async function pressWeb(url, body) {
    try {
      await post(url, body)
    } catch (error) {
      const closed = await phone.dismissWindow()
      await phone.web()
      if (!closed) throw error
      await post(url, body)
    }
  }
  /** 指を置いてから離すまで */
  const finger = (x, y, moves) =>
    post('/actions', {
      actions: [
        {
          type: 'pointer',
          id: 'finger',
          parameters: { pointerType: 'touch' },
          actions: [{ type: 'pointerMove', duration: 0, x, y }, { type: 'pointerDown', button: 0 }, ...moves, { type: 'pointerUp', button: 0 }],
        },
      ],
    })
  let shots = 0
  let cancelled = 0

  /** 指の見張りを置く。置けたら true */
  const watchFinger = () => phone.run(WATCH_FINGER).then(() => true, () => false)
  /** 指の結果を読む。ページを移った直後は返事が来ないことがあるので、長くは待たない。読めなければ null（ページが替わっていても null） */
  const fingerNow = () => post('/execute/sync', { script: 'return window.finger', args: [] }, 20_000).catch(() => null)
  /** 置いた指を、離す前に iPhone が取り消して、押したことにもなっていないか */
  async function fingerCancelled() {
    for (let i = 0; i < 4; i++) {
      const state = await fingerNow()
      // 指の合図が遅れて届くことがあるので、置いた・まだ何も届いていない、の間は少し待つ
      if (state !== 'down' && state !== 'none') return state === 'cancelled'
      await wait(250)
    }
    return false
  }
  /** 取り消した理由を追えるように、そのときの画面と、iPhone の記録のうち取り消しに触れた行を残す */
  async function noteCancelled(css) {
    console.log(`  iPhone が指を取り消した: ${css}`)
    await phone.shot('finger-cancelled', { source: true }).catch(() => {})
    try {
      const told = 'eventMessage CONTAINS[c] "cancel" AND (process == "backboardd" OR process == "SpringBoard" OR process == "MobileSafari" OR process == "testmanagerd" OR process CONTAINS "WebDriverAgent")'
      const log = execFileSync('xcrun', ['simctl', 'spawn', udid, 'log', 'show', '--last', '3m', '--style', 'compact', '--info', '--predicate', told], { encoding: 'utf8', timeout: 180_000, maxBuffer: 64 * 1024 * 1024 })
      fs.writeFileSync(path.join(out, `${String(shots).padStart(2, '0')}-finger-cancelled.log`), log)
    } catch (error) {
      console.log(`  iPhone の記録を読めない: ${error.message.split('\n')[0]}`)
    }
    await phone.web()
  }

  const phone = {
    async native() {
      await post('/context', { name: 'NATIVE_APP' })
    },
    /** 別のアプリ（カレンダーなど）が前に出ていたら、Safari に戻す */
    async backToSafari() {
      await phone.native()
      await post('/execute/sync', { script: 'mobile: activateApp', args: [{ bundleId: 'com.apple.mobilesafari' }] })
      await wait(2000)
      await phone.web()
    },
    async web() {
      for (let i = 0; i < 20; i++) {
        const name = (await get('/contexts')).filter((context) => context.startsWith('WEBVIEW')).at(-1)
        if (name) return post('/context', { name })
        await wait(1000)
      }
      throw new Error('Safari の画面が見つかりません')
    },
    go: (url) => post('/url', { url }),
    run: (script, ...args) => post('/execute/sync', { script, args }),
    /** ページを開き、押したり打ったりできるようになるまで待つ */
    async open(url) {
      await phone.web()
      await phone.go(url)
      // 遅い Mac では、前の画面のまま次へ進んでしまうことがある。移ったことと、画面の部品が動きだしたこと（React の印が付く）を待つ
      await phone.until(
        `location.pathname === ${JSON.stringify(new URL(url).pathname)} && document.readyState === "complete" && [...document.querySelectorAll("main *")].some((node) => Object.keys(node).some((key) => key.startsWith("__reactProps")))`,
        120_000
      )
      await wait(2000)
    },
    /**
     * 画面の中が、条件（JavaScript の式）のとおりになるまで待つ。
     * ページを移った直後の問いかけは、消える前のページに送られて、返事が来ないことがある。そのときは、1度だけ聞き直す。
     * 返事に2秒を超えると、Appium は窓が出ていないかを見て、出ていれば断る。このとき、コメントの欄（文字の欄とボタン）を窓と見まちがえる。断られたら、時間いっぱいまで聞き直す
     */
    async until(expression, timeout = 30_000) {
      let until = Date.now() + timeout
      let askedAgain = false
      let refused = ''
      while (Date.now() < until) {
        try {
          const value = await post('/execute/sync', { script: `return ${expression}`, args: [] }, ANSWER_TIMEOUT)
          if (value) return value
        } catch (error) {
          if (error.message.includes('modal dialog')) {
            refused = `（断られた: ${error.message}）`
          } else {
            if (askedAgain || error.code !== NO_ANSWER) throw error
            console.log(`聞き直す: ${error.message}`)
            askedAgain = true
            until = Date.now() + timeout
          }
        }
        await wait(500)
      }
      throw new Error(`${timeout / 1000}秒待っても、こうならない: ${expression}${refused}`)
    },
    /** native の画面で、条件に合う部品を探す。見つかるまで待つ */
    async find(predicate, { timeout = 15_000 } = {}) {
      const until = Date.now() + timeout
      do {
        const found = await post('/elements', { using: '-ios predicate string', value: predicate })
        if (found.length > 0) return found.map((element) => element[ELEMENT])
        await wait(500)
      } while (Date.now() < until)
      return []
    },
    label: (id) => get(`/element/${id}/attribute/label`),
    rect: (id) => get(`/element/${id}/rect`),
    tap: (id) => post(`/element/${id}/click`),
    /** native の画面の座標に、指を置いて離す */
    press: (x, y, duration) => finger(x, y, [{ type: 'pause', duration }]),
    /** native の画面で、指を上下に動かす。離す前に止めて、はずみで流れないようにする */
    drag: (x, from, to) =>
      finger(x, from, [
        { type: 'pointerMove', duration: 600, x, y: to },
        { type: 'pause', duration: 300 },
      ]),
    /** native の画面の座標を、軽く押す */
    tapAt: (x, y) => post('/execute/sync', { script: 'mobile: tap', args: [{ x, y }] }),
    /** 画面の中の位置と、指で押す位置のずれを測り直す。Appium は前に測った値を使い回すので、画面が動いている間に測ったずれた値が残ることがある */
    measure: () => phone.run('mobile: calibrateWebToRealCoordinatesTranslation'),
    /** 画面の中の部品。出てくるまで待つ */
    async element(css) {
      await phone.until(`document.querySelector(${JSON.stringify(css)}) !== null`)
      return (await post('/element', { using: 'css selector', value: css }))[ELEMENT]
    },
    /** キーボードを出す。起動した直後は、欄に文字を入れても出ないことや、待つ間に欄から離れることがある。そのときは、人と同じように欄を押す */
    async openKeyboard() {
      const field = await phone.run('return "#" + document.activeElement.id')
      await phone.native()
      const shown = await phone.find("type == 'XCUIElementTypeButton' AND name IN {'Done', '完了'}", { timeout: 5000 })
      await phone.web()
      if (shown.length > 0) return
      await phone.reveal(field)
      await pressWeb(`/element/${await phone.element(field)}/click`)
    },
    /** キーボードが出ていれば、右上の「✓」（Done）で閉じる */
    async closeKeyboard() {
      await phone.native()
      const [done] = await phone.find("type == 'XCUIElementTypeButton' AND name IN {'Done', '完了'}", { timeout: 0 })
      if (done) {
        await phone.tap(done)
        for (let i = 0; i < 10 && (await phone.find("type == 'XCUIElementTypeKeyboard'", { timeout: 0 })).length > 0; i++) await wait(500)
        await wait(1000)
      }
      await phone.web()
    },
    /**
     * 画面をふさぐ窓が出ていれば閉じる。native の画面のまま終わる。
     * パスワードを保存するかの窓（止める設定が効かない iOS のため）と、Safari を初めて開いたときに遅れて出る案内の吹き出し
     */
    async dismissWindow() {
      await phone.native()
      // 吹き出しが無いときに「×」の印だけで探すと、写真を選ぶ画面の別のボタンを押しかねない
      const [tip] = await phone.find("name == 'TipView'", { timeout: 0 })
      const [button] = await phone.find(tip ? "type == 'XCUIElementTypeButton' AND name == 'xmark.circle.fill'" : "type == 'XCUIElementTypeButton' AND label IN {'Not Now', '今はしない'}", { timeout: 0 })
      if (!button) return false
      await phone.tap(button)
      await wait(1000)
      return true
    },
    /**
     * 部品を、上下のバーに隠れない所まで動かす。ページの端なら、動かせる所まで。
     * 部品の位置の起点は、ページの先頭の位置から逆算する。visualViewport.offsetTop は、キーボードが出ている間、起点が違う
     */
    async reveal(css) {
      const moved = await phone.run(`
        const { top, height } = document.querySelector(${JSON.stringify(css)}).getBoundingClientRect()
        const middle = top + height / 2 - (visualViewport.pageTop + document.documentElement.getBoundingClientRect().top)
        if (middle > 120 && middle < visualViewport.height - 120) return false
        scrollBy({ top: middle - visualViewport.height / 2, behavior: 'instant' })
        return true`)
      if (moved) await wait(1000)
    },
    /**
     * ボタンを、キーボードの上のバーと住所の印に隠れない所まで、指で動かす。
     * キーボードが出ている間は、画面の中から測った位置が本当の位置とずれることがあるので、iPhone 側の位置で測る
     */
    async revealAboveKeyboard(css) {
      const label = await phone.run(`return document.querySelector(${JSON.stringify(css)}).innerText.trim()`)
      await phone.native()
      let last = null
      for (let i = 0; i < 20; i++) {
        const [button] = await phone.find(`type == 'XCUIElementTypeButton' AND label == '${label}'`)
        if (!button) throw new Error(`「${label}」が見えない`)
        const { y, height } = await phone.rect(button)
        const [done] = await phone.find("type == 'XCUIElementTypeButton' AND name IN {'Done', '完了'}", { timeout: 0 })
        // キーボードが出て、続けて2回同じ場所になるまで、画面はまだ動いている
        if (done && y === last) {
          const [address] = await phone.find("name == 'TabBarItemTitle'", { timeout: 0 })
          const tops = await Promise.all([done, address].filter(Boolean).map(async (id) => (await phone.rect(id)).y))
          const edge = Math.min(...tops) - 20
          if (y + height < edge) return phone.web()
          await phone.drag(200, 400, 400 - Math.min(y + height - edge + 40, 300))
        }
        last = y
        await wait(500)
      }
      throw new Error(`「${label}」が、キーボードの上に出てこない（最後は ${last}）`)
    },
    /**
     * 画面の中の部品を、指で押す。キーボードが出ていると部品が隠れるので、先に閉じる。
     * 画面の端にあると、Safari の下のバーのほうを押してしまうので、人と同じように、見やすい所まで動かしてから押す。
     * シミュレータは、置いた指を、離す前に取り消すことがある（touchcancel。画面には「押した」が届かない）。
     * 押していないのと同じなので、1度だけ押し直す。離した指（touchend）が効かないのは、サイトの不具合として試しの側で落とす。
     * native: 押すと iPhone 側の画面（写真や日時を選ぶ画面など）が開く部品。開いている間に画面の中へ聞けるかは確かめていないので、取り消しを確かめない
     */
    async tapWeb(css, { keyboard = false, native = false } = {}) {
      const element = await phone.element(css)
      const typing = await phone.run('return Boolean(document.activeElement?.matches("input:not([type=file]), textarea"))')
      if (typing) await (keyboard ? phone.openKeyboard() : phone.closeKeyboard())
      await (typing && keyboard ? phone.revealAboveKeyboard(css) : phone.reveal(css))
      // 見張りを置けなかったときは、前に押したときの結果が残っているかもしれないので、確かめない
      const watching = !native && (await watchFinger())
      await pressWeb(`/element/${element}/click`)
      if (!watching || !(await fingerCancelled())) return
      await noteCancelled(css)
      // 記録を残している間に、遅れて押したことになっていたら（ページが替わったときも）、押さない
      if ((await fingerNow()) !== 'cancelled') return
      console.log(`  押し直す（${++cancelled}回目）`)
      const rewatching = await watchFinger()
      await pressWeb(`/element/${await phone.element(css)}/click`)
      if (rewatching && (await fingerCancelled())) console.log('  押し直した指も、iPhone が取り消した')
    },
    /** iPhone が指を取り消して、押し直した回数 */
    cancelledTaps: () => cancelled,
    /** 画面に見えている文字の真ん中を、指で押す。押すと別の部品（隠してある欄など）が動くボタンに使う */
    async tapText(text) {
      await phone.native()
      const [id] = await phone.find(`type == 'XCUIElementTypeStaticText' AND label == '${text}'`)
      if (!id) throw new Error(`「${text}」が見えない`)
      const { x, y, width, height } = await phone.rect(id)
      await phone.press(Math.round(x + width / 2), Math.round(y + height / 2), 100)
    },
    async typeWeb(css, text) {
      await pressWeb(`/element/${await phone.element(css)}/value`, { text })
    },
    /** 画面の写真を残す。source を付けると、iPhone 側の窓も入った部品の一覧も残す */
    async shot(name, { source = false } = {}) {
      const file = path.join(out, `${String(++shots).padStart(2, '0')}-${name}`)
      fs.writeFileSync(`${file}.png`, Buffer.from(await get('/screenshot'), 'base64'))
      if (!source) return
      await phone.native()
      fs.writeFileSync(`${file}.xml`, await get('/source'))
    },
    close: () => send('DELETE', base),
  }
  // 起動した直後は、画面の中への問いかけに答えないことがある。1つめの試しが巻き込まれないように、答えてから渡す
  for (let i = 0; i < 3; i++) {
    try {
      await phone.web()
      await phone.run('return 1')
      break
    } catch (error) {
      console.log(`Safari の返事を待つ: ${error.message}`)
    }
  }
  return phone
}
