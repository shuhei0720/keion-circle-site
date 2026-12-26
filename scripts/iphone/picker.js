// iPhone の「写真を選ぶ」画面の操作。
import { wait } from './driver.js'

const LIBRARY = "label IN {'Photo Library', '写真ライブラリ'}"
const CLOSE = "type == 'XCUIElementTypeButton' AND name == 'Cancel'"
const ADD = "type == 'XCUIElementTypeButton' AND name == 'Add'"
const items = (kinds) => `type == 'XCUIElementTypeImage' AND (${kinds.map((kind) => `label BEGINSWITH '${kind}'`).join(' OR ')})`
/** 下に出る「2 Photos」のような数 */
const picked = (count) => `type == 'XCUIElementTypeStaticText' AND label MATCHES '${count} (Photo|Video|Item)s?.*'`

/**
 * ファイルを選ぶ欄を押し、写真アプリから選んで、サイトの画面へ戻る。
 * タップが1度では効かないことがあるので、選べたことを確かめながら進む。
 * @param {string} css 欄（または、そのラベル）
 * @param {{ name: string, kinds?: string[], count?: number, single?: boolean }} options kinds: 選ぶもの（Photo / Video）。並んでいる順に count 個選ぶ
 */
export async function pickFromLibrary(phone, css, { name, kinds = ['Photo'], count = 1, single = false }) {
  let library
  for (let i = 0; i < 3 && !library; i++) {
    await phone.web()
    await phone.tapWeb(css)
    await phone.native()
    ;[library] = await phone.find(LIBRARY, { timeout: 5000 })
  }
  if (!library) throw new Error('「写真ライブラリ」のメニューが出ない')
  await phone.tap(library)

  for (let i = 0; i < count; i++) {
    let done = false
    for (let retry = 0; retry < 5 && !done; retry++) {
      const list = await phone.find(items(kinds), { timeout: 30_000 })
      if (list.length <= i) {
        // 1枚の欄では、選んだとたんに閉じる
        if (single && retry > 0) {
          done = true
          break
        }
        throw new Error(`選べるものが ${list.length} 個しか無い`)
      }
      await phone.tap(list[i])
      done = (await phone.find(single ? ADD : picked(i + 1), { timeout: 3000 })).length > 0
      if (single && !done) done = (await phone.find(CLOSE, { timeout: 0 })).length === 0
    }
    if (!done) throw new Error(`${i + 1}個目を選べない`)
  }
  await phone.shot(`${name}-picked`, { source: true })
  const [add] = await phone.find(ADD, { timeout: 2000 })
  if (add) await phone.tap(add)
  for (let i = 0; i < 60 && (await phone.find(CLOSE, { timeout: 0 })).length > 0; i++) await wait(1000)
  if ((await phone.find(CLOSE, { timeout: 0 })).length > 0) throw new Error('選ぶ画面が閉じない')
  await phone.web()
}

/** 選ぶ画面が開いたままなら閉じる（失敗したあと、次へ進めるようにする） */
export async function closePicker(phone) {
  await phone.native()
  const [cancel] = await phone.find(CLOSE, { timeout: 0 })
  if (cancel) await phone.tap(cancel)
  await wait(1500)
  await phone.web()
}
