// iPhone の「写真を選ぶ」画面の操作。
// 遅い Mac では、押してから画面が変わるまでに何秒もかかる。いまの画面と選んだ数を読んでから、次の操作をする。
import { wait } from './driver.js'

const button = (condition) => `type == 'XCUIElementTypeButton' AND ${condition}`
const LIBRARY = button("label IN {'Photo Library', '写真ライブラリ'}")
const CLOSE = button("name == 'Cancel'")
const ADD = button("name == 'Add' AND enabled == true")
const COLLECTIONS = button("name == 'Collections' AND value == '1'")
const ALL_PHOTOS = button("name == 'Photos'")
/** 下に出る「2 Photos」のような数 */
const COUNT = "type == 'XCUIElementTypeStaticText' AND label MATCHES '[0-9]+ (Photo|Video|Item)s?.*'"
const items = (kinds) => `type == 'XCUIElementTypeImage' AND (${kinds.map((kind) => `label BEGINSWITH '${kind}'`).join(' OR ')})`

const isShown = async (phone, predicate, timeout = 0) => (await phone.find(predicate, { timeout })).length > 0

/** 条件に合う部品が消えるまで待つ。消えたら true */
async function untilGone(phone, predicate, seconds) {
  for (let i = 0; i < seconds; i++) {
    if (!(await isShown(phone, predicate))) return true
    await wait(1000)
  }
  return false
}

/** いま選んでいる数 */
async function pickedCount(phone) {
  const [label] = await phone.find(COUNT, { timeout: 0 })
  // 画面が閉じるところだと、見つけたあとに消えていることがある
  return label ? parseInt(await phone.label(label).catch(() => '0'), 10) : 0
}

/** 欄を押して、写真を選ぶ画面を開く */
async function openPicker(phone, css) {
  for (let i = 0; i < 5; i++) {
    await phone.web()
    await phone.tapWeb(css)
    await phone.native()
    if (!(await isShown(phone, LIBRARY, 10_000))) continue
    // メニューが開き切る前に押すと、何も起きない
    for (let retry = 0; retry < 3; retry++) {
      await wait(2000)
      const [library] = await phone.find(LIBRARY, { timeout: 0 })
      if (library) await phone.tap(library)
      if (await isShown(phone, CLOSE, 20_000)) {
        await wait(2000)
        if (await isShown(phone, COLLECTIONS)) await phone.tap((await phone.find(ALL_PHOTOS))[0])
        return
      }
    }
  }
  throw new Error('写真を選ぶ画面が開かない')
}

/**
 * ファイルを選ぶ欄を押し、写真アプリから選んで、サイトの画面へ戻る。
 * @param {string} css 欄（または、そのラベル）
 * @param {{ name: string, kinds?: string[], count?: number, single?: boolean }} options kinds: 選ぶもの（Photo / Video）。並んでいる順に count 個選ぶ
 */
export async function pickFromLibrary(phone, css, { name, kinds = ['Photo'], count = 1, single = false }) {
  await openPicker(phone, css)
  for (let i = 0; i < count; i++) {
    let done = false
    for (let retry = 0; retry < 3 && !done; retry++) {
      const list = await phone.find(items(kinds), { timeout: 30_000 })
      if (list.length <= i) throw new Error(`選べるものが ${list.length} 個しか無い`)
      await phone.tap(list[i])
      // もう一度押すと外れるので、数が増えるのをよく待つ。1枚の欄では、選んだとたんに閉じる
      for (let second = 0; second < 15 && !done; second++) {
        done = (await pickedCount(phone)) === i + 1 || (single && !(await isShown(phone, CLOSE)))
        if (!done) await wait(1000)
      }
    }
    if (!done) throw new Error(`${i + 1}個目を選べない`)
  }
  await phone.shot(`${name}-picked`, { source: true })
  const [add] = await phone.find(ADD, { timeout: 2000 })
  if (add) await phone.tap(add)
  if (!(await untilGone(phone, CLOSE, 60))) throw new Error('選ぶ画面が閉じない')
  await phone.web()
}

/** 選ぶ画面が開いたままなら閉じる（失敗したあと、次へ進めるようにする） */
export async function closePicker(phone) {
  await phone.native()
  for (let i = 0; i < 3; i++) {
    const [cancel] = await phone.find(CLOSE, { timeout: 5000 })
    if (!cancel) break
    await phone.tap(cancel)
    await untilGone(phone, CLOSE, 15)
  }
  await phone.web()
}
