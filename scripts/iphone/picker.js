// iPhone の「写真を選ぶ」画面の操作。
// 遅い Mac では、押してから画面が変わるまでに何秒もかかる。いまの画面と選んだ数を読んでから、次の操作をする。
import { wait } from './driver.js'

const button = (condition) => `(type == 'XCUIElementTypeButton' AND ${condition})`
const LIBRARY = button("label IN {'Photo Library', '写真ライブラリ'}")
// 1枚だけ選ぶ欄では、押した写真が大きく出て、その画面の「✓」で決まる（ReviewScreen）
const REVIEW = button("name ENDSWITH 'ReviewScreenDone'")
const CLOSE = button("(name == 'Cancel' OR name ENDSWITH 'ReviewScreenCancel')")
const ADD = button("((name == 'Add' AND enabled == true) OR name ENDSWITH 'ReviewScreenDone')")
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

/**
 * 写真のマスの押し方。マスは「見えない部品」として登録されていて、部品を押す頼み（click）はほとんど効かないので、座標で押す。
 * 効いたものを、次から先に使う
 */
const TOUCHES = [
  { name: '指を0.1秒置く', run: (phone, x, y) => phone.press(x, y, 100) },
  { name: '座標を軽く押す', run: (phone, x, y) => phone.tapAt(x, y) },
  { name: '指を0.05秒置く', run: (phone, x, y) => phone.press(x, y, 50) },
  { name: '部品を押す', run: (phone, _x, _y, id) => phone.tap(id) },
]

/** いま選んでいる数 */
async function pickedCount(phone) {
  const [label] = await phone.find(COUNT, { timeout: 0 })
  // 画面が閉じるところだと、見つけたあとに消えていることがある
  return label ? parseInt(await phone.label(label).catch(() => '0'), 10) : 0
}

/** 欄を押して、写真を選ぶ画面を開く。遅れて出たメニューや画面も見落とさないように、毎回いまの様子から始める */
async function openPicker(phone, target) {
  for (let i = 0; i < 8; i++) {
    await phone.dismissWindow()
    if (await isShown(phone, CLOSE)) {
      await wait(2000)
      if (await isShown(phone, COLLECTIONS)) await phone.tap((await phone.find(ALL_PHOTOS))[0])
      return
    }
    if (await isShown(phone, LIBRARY)) {
      // メニューが開き切る前に押すと、何も起きない
      await wait(2000)
      const [library] = await phone.find(LIBRARY, { timeout: 0 })
      if (library) await phone.tap(library)
      await isShown(phone, CLOSE, 20_000)
      continue
    }
    await phone.web()
    if (i > 0) await phone.measure().catch((error) => console.log(`  測り直せない: ${error.message}`))
    await (typeof target === 'string' ? phone.tapWeb(target, { native: true }) : phone.tapText(target.text))
    await phone.native()
    await isShown(phone, `${LIBRARY} OR ${CLOSE}`, 30_000)
  }
  throw new Error('写真を選ぶ画面が開かない')
}

/**
 * ファイルを選ぶ欄を押し、写真アプリから選んで、サイトの画面へ戻る。
 * @param {string | { text: string }} target 押す所の CSS（欄か、隠した欄の代わりのラベル）。CSS で指せないときは、見えているボタンの文字
 * @param {{ name: string, kinds?: string[], count?: number, single?: boolean }} options kinds: 選ぶもの（Photo / Video）。並んでいる順に count 個選ぶ
 */
export async function pickFromLibrary(phone, target, { name, kinds = ['Photo'], count = 1, single = false }) {
  await openPicker(phone, target)
  for (let i = 0; i < count; i++) {
    const isPicked = async () => (single ? await isShown(phone, REVIEW) : (await pickedCount(phone)) === i + 1)
    let done = false
    for (const touch of [...TOUCHES]) {
      // 遅い Mac では、はじめて開いたときに「Loading…」が30秒を超えることがある
      const list = await phone.find(items(kinds), { timeout: 120_000 })
      if (list.length <= i) throw new Error(`選べるものが ${list.length} 個しか無い`)
      const { x, y, width, height } = await phone.rect(list[i])
      await touch.run(phone, Math.round(x + width / 2), Math.round(y + height / 2), list[i]).catch((error) => console.log(`  ${touch.name}: ${error.message}`))
      // もう一度押すと外れるので、数が増えるのをよく待つ
      for (let retry = 0; retry < 8 && !done; retry++) {
        done = await isPicked()
        if (!done) await wait(1000)
      }
      console.log(`  ${i + 1}個目 ${touch.name}: ${done ? '選べた' : '効かない'}`)
      if (!done) continue
      TOUCHES.sort((a, b) => Number(b === touch) - Number(a === touch))
      break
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
