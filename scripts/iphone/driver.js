// iPhone シミュレータの Safari を、Appium（http://localhost:4723）を通して動かす。
// 画面の中（web）と、写真を選ぶ画面のような iPhone 側の画面（native）を行き来する。
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const APPIUM = 'http://localhost:4723'
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const CONNECT_TIMEOUT = 20 * 60_000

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
    request.on('timeout', () => request.destroy(new Error(`${method} ${url}: 応答が無い`)))
    request.end(body && JSON.stringify(body))
  })
}

/** Safari につなぐ。GitHub の Mac は遅いときがあり、1度目に間に合わないことがあるので、もう1度だけ試す */
async function connect(options) {
  try {
    return await send('POST', '/session', options, CONNECT_TIMEOUT)
  } catch (error) {
    console.log(`つなぎ直す: ${error.message}`)
    return send('POST', '/session', options, CONNECT_TIMEOUT)
  }
}

/** @param {string} out 画面の写真と、画面の部品の一覧を置く場所 */
export async function openSafari(udid, out) {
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
      },
    },
  })
  const base = `/session/${sessionId}`
  const post = (url, body = {}) => send('POST', base + url, body)
  const get = (url) => send('GET', base + url)
  let shots = 0

  const phone = {
    async native() {
      await post('/context', { name: 'NATIVE_APP' })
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
    /** 画面の中が、条件（JavaScript の式）のとおりになるまで待つ */
    async until(expression, timeout = 30_000) {
      const until = Date.now() + timeout
      while (Date.now() < until) {
        const value = await phone.run(`return ${expression}`)
        if (value) return value
        await wait(500)
      }
      throw new Error(`${timeout / 1000}秒待っても、こうならない: ${expression}`)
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
    press: (x, y, duration) =>
      post('/actions', {
        actions: [
          {
            type: 'pointer',
            id: 'finger',
            parameters: { pointerType: 'touch' },
            actions: [
              { type: 'pointerMove', duration: 0, x, y },
              { type: 'pointerDown', button: 0 },
              { type: 'pause', duration },
              { type: 'pointerUp', button: 0 },
            ],
          },
        ],
      }),
    /** native の画面の座標を、軽く押す */
    tapAt: (x, y) => post('/execute/sync', { script: 'mobile: tap', args: [{ x, y }] }),
    /** 画面の中の部品。出てくるまで待つ */
    async element(css) {
      await phone.until(`document.querySelector(${JSON.stringify(css)}) !== null`)
      return (await post('/element', { using: 'css selector', value: css }))[ELEMENT]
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
    /** 画面の中の部品を、指で押す。キーボードが出ていると部品が隠れるので、先に閉じる */
    async tapWeb(css, { keyboard = false } = {}) {
      if (!keyboard && (await phone.run('return Boolean(document.activeElement?.matches("input:not([type=file]), textarea"))'))) await phone.closeKeyboard()
      await post(`/element/${await phone.element(css)}/click`)
    },
    /** 画面に見えている文字の真ん中を、指で押す。押すと別の部品（隠してある欄など）が動くボタンに使う */
    async tapText(text) {
      await phone.native()
      const [id] = await phone.find(`type == 'XCUIElementTypeStaticText' AND label == '${text}'`)
      if (!id) throw new Error(`「${text}」が見えない`)
      const { x, y, width, height } = await phone.rect(id)
      await phone.press(Math.round(x + width / 2), Math.round(y + height / 2), 100)
    },
    async typeWeb(css, text) {
      await post(`/element/${await phone.element(css)}/value`, { text })
    },
    /** 画面の写真を残す。source を付けると、部品の一覧も残す */
    async shot(name, { source = false } = {}) {
      const file = path.join(out, `${String(++shots).padStart(2, '0')}-${name}`)
      fs.writeFileSync(`${file}.png`, Buffer.from(await get('/screenshot'), 'base64'))
      if (source) fs.writeFileSync(`${file}.xml`, await get('/source'))
    },
    close: () => send('DELETE', base),
  }
  return phone
}
