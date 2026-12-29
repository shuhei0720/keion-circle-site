/** @jest-environment jsdom */
import { loadUnsavedInput, removeOldInputs, removeUnsavedInput, removeUnsavedInputs, saveUnsavedInput } from '../unsaved-input'

const NOW = Date.parse('2026-12-29T00:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const place = { userId: 'u1', page: '/fees/new', form: 'fee' }
const input = { version: null, fields: { title: { was: '', now: '合宿' } } }
const keys = () => Object.keys(localStorage).filter((key) => key !== 'bold-signed-out')

beforeEach(() => {
  localStorage.clear()
  // 画面を開いた状態から始める
  loadUnsavedInput(place, null, NOW)
})
afterEach(() => jest.restoreAllMocks())

it('残した内容を、そのまま読める。消したら読めない', () => {
  saveUnsavedInput(place, input, NOW)
  expect(loadUnsavedInput(place, null, NOW + 1000)).toEqual(input)
  removeUnsavedInput(place)
  expect(loadUnsavedInput(place, null, NOW + 1000)).toBeNull()
})

it('ページ（検索部分も）とフォームごとに、別々に残る', () => {
  saveUnsavedInput(place, input, NOW)
  expect(loadUnsavedInput({ ...place, page: '/fees/new?from=a' }, null, NOW)).toBeNull()
  expect(loadUnsavedInput({ ...place, form: 'other' }, null, NOW)).toBeNull()
  expect(loadUnsavedInput(place, null, NOW)).toEqual(input)
})

it('1日たったら、ほかのページの分も一緒に消える', () => {
  saveUnsavedInput(place, input, NOW)
  const other = { ...place, page: '/polls/new' }
  expect(loadUnsavedInput(other, null, NOW + DAY - 1)).toBeNull()
  expect(keys()).toHaveLength(1)
  expect(loadUnsavedInput(other, null, NOW + DAY)).toBeNull()
  expect(keys()).toHaveLength(0)
})

it('版が違えば使わず、消す', () => {
  saveUnsavedInput(place, { ...input, version: 'v1' }, NOW)
  expect(loadUnsavedInput(place, 'v1', NOW)).toEqual({ ...input, version: 'v1' })
  expect(loadUnsavedInput(place, 'v2', NOW)).toBeNull()
  expect(keys()).toHaveLength(0)
})

it('別の人が開くと、前の人の分は消える。ログインしていない人の分も同じ', () => {
  saveUnsavedInput(place, input, NOW)
  expect(loadUnsavedInput({ ...place, userId: 'u2' }, null, NOW)).toBeNull()
  expect(keys()).toHaveLength(0)

  saveUnsavedInput({ ...place, userId: null }, input, NOW)
  expect(loadUnsavedInput({ ...place, userId: null }, null, NOW)).toEqual(input)
  expect(loadUnsavedInput(place, null, NOW)).toBeNull()
  expect(keys()).toHaveLength(0)
})

it('ログアウトで全部消え、次に画面を開くまで書き戻さない。ほかの仕組みの分は消さない', () => {
  localStorage.setItem('bold-post:u1:new', '{}')
  saveUnsavedInput(place, input, NOW)
  removeUnsavedInputs(NOW + 1)
  saveUnsavedInput(place, input, NOW + 2)
  expect(keys()).toEqual(['bold-post:u1:new'])
  loadUnsavedInput(place, null, NOW + 3)
  saveUnsavedInput(place, input, NOW + 3)
  expect(keys()).toHaveLength(2)
})

it('ほかのタブでログアウトしたあとも、開いたままのフォームから書き戻さない', () => {
  // ほかのタブで開いたときと同じように、別に読み込む
  jest.isolateModules(() => jest.requireActual<typeof import('../unsaved-input')>('../unsaved-input').removeUnsavedInputs(NOW + 1))
  saveUnsavedInput(place, input, NOW + 2)
  expect(keys()).toHaveLength(0)
})

it('端末の時計が進んだり戻ったりしても、ログアウトのあとは書き戻さず、開き直せば残る', () => {
  removeUnsavedInputs(NOW + DAY)
  saveUnsavedInput(place, input, NOW + 1)
  expect(keys()).toHaveLength(0)
  loadUnsavedInput(place, null, NOW + 2)
  saveUnsavedInput(place, input, NOW + 2)
  expect(keys()).toHaveLength(1)
  removeUnsavedInputs(NOW - DAY)
  saveUnsavedInput(place, input, NOW + 3)
  expect(keys()).toHaveLength(0)
})

it('ログインしていない人の分は、ログアウトでは消えず、残し続けられる', () => {
  const guest = { ...place, userId: null }
  loadUnsavedInput(guest, null, NOW)
  saveUnsavedInput(guest, input, NOW)
  removeUnsavedInputs(NOW + 1)
  expect(keys()).toHaveLength(1)
  saveUnsavedInput(guest, { ...input, fields: { title: { was: '', now: '直した' } } }, NOW + 2)
  expect(loadUnsavedInput(guest, null, NOW + 3)?.fields.title.now).toBe('直した')
})

it('古いものだけを消す', () => {
  saveUnsavedInput(place, input, NOW)
  removeOldInputs(NOW + DAY - 1)
  expect(keys()).toHaveLength(1)
  removeOldInputs(NOW + DAY)
  expect(keys()).toHaveLength(0)
})

it.each([
  ['JSON でない', '{'],
  ['空', 'null'],
  ['日時が無い', JSON.stringify(input)],
  ['欄が無い', JSON.stringify({ savedAt: NOW, version: null })],
  ['欄の形が違う', JSON.stringify({ savedAt: NOW, version: null, fields: { title: 'x' } })],
  ['欄の値が文字でない', JSON.stringify({ savedAt: NOW, version: null, fields: { title: { was: '', now: 1 } } })],
])('壊れた値は使わず、消す: %s', (_label, raw) => {
  saveUnsavedInput(place, input, NOW)
  localStorage.setItem(keys()[0], raw)
  expect(loadUnsavedInput(place, null, NOW)).toBeNull()
  expect(keys()).toHaveLength(0)
})

it('保存できない設定のブラウザでも、落ちない', () => {
  const refuse = () => {
    throw new Error('SecurityError')
  }
  jest.spyOn(window, 'localStorage', 'get').mockImplementation(refuse)
  expect(loadUnsavedInput(place, null, NOW)).toBeNull()
  expect(() => saveUnsavedInput(place, input, NOW)).not.toThrow()
  expect(() => removeUnsavedInput(place)).not.toThrow()
  expect(() => removeUnsavedInputs(NOW)).not.toThrow()
  expect(() => removeOldInputs(NOW)).not.toThrow()
})
