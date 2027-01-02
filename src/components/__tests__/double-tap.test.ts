import { awaitReply, isDoubleTap } from '../double-tap'

const button = (text: string) => Object.assign(document.createElement('button'), { textContent: text })
const join = button('担当に入る')
const leave = button('外れる')
let clock = 0
/** 前に押してから after ミリ秒後に、(x, 100) を押す */
const tap = (currentTarget: Element, after: number, x = 100, detail = 1) => isDoubleTap({ currentTarget, timeStamp: (clock += after), clientX: x, clientY: 100, detail })

describe('isDoubleTap', () => {
  beforeEach(() => tap(join, 10_000))

  it.each([
    ['同じ場所', 300, 100],
    ['間も、ずれも、ぎりぎり続けて押した範囲', 499, 123],
  ])('続けて押して、入れ替わった別のボタンに当たった（%s）→ true', (_, after, x) => {
    expect(tap(leave, after, x)).toBe(true)
  })

  it.each([
    ['間が空いた', leave, 500, 100],
    ['離れた場所の別のボタン', leave, 300, 124],
    ['同じボタンの続け押し', join, 100, 100],
  ])('%s → false', (_, next, after, x) => {
    expect(tap(next, after, x)).toBe(false)
  })

  it.each([
    ['字', (done: HTMLElement) => (done.textContent = '取り消す')],
    ['読み上げ用の名前', (done: HTMLElement) => done.setAttribute('aria-label', '「椅子」の済みを取り消す')],
  ])('同じボタンでも、%sが変わっていたら、別のボタンとして止める', (_, change) => {
    const done = button('済みにする')
    tap(done, 10_000)
    change(done)
    expect(tap(done, 300)).toBe(true)
  })

  it('3回続けて押しても、最後まで止める。少し待てば押せる', () => {
    expect([tap(leave, 300), tap(leave, 300), tap(leave, 500)]).toEqual([true, true, false])
  })

  it('返事が遅いときは、返事が来た時刻から数える', () => {
    awaitReply()(clock + 900)
    expect(tap(leave, 1_000)).toBe(true)
    awaitReply()(clock + 900)
    expect(tap(leave, 1_400)).toBe(false)
  })

  it('返事を待つ間に別のボタンを押したら、返事が来ても、そのボタンは数え直さない', () => {
    const replied = awaitReply()
    tap(button('この予定を削除'), 2_000)
    replied(clock + 900)
    expect(tap(button('削除する'), 1_200)).toBe(false)
  })

  it.each(['pointercancel', 'wheel'])('画面を送ったあと（%s）は、同じ場所の別のボタンも止めない', (type) => {
    window.dispatchEvent(new Event(type))
    expect(tap(leave, 300)).toBe(false)
  })

  it('キーボードでの操作は止めない', () => {
    expect(tap(leave, 10, 100, 0)).toBe(false)
    // 前に指で押した分も、もう続きではない
    expect(tap(button('取り消す'), 10)).toBe(false)
  })
})
