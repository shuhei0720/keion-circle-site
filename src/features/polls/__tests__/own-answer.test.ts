/** @jest-environment jsdom */
import { readOwnAnswer, rememberOwnAnswer, watchOwnAnswer } from '../own-answer'

const NOW = Date.parse('2026-12-31T00:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const KEY = 'bold-answered:poll1'

beforeEach(() => localStorage.clear())
afterEach(() => jest.restoreAllMocks())

it('覚えた回答は、その日程調整でだけ読める', () => {
  rememberOwnAnswer('poll1', 'guest1', NOW)
  expect(readOwnAnswer('poll1', NOW + 1000)).toBe('guest1')
  expect(readOwnAnswer('poll2', NOW + 1000)).toBeNull()
})

it('答え直したら、新しいほうを覚える', () => {
  rememberOwnAnswer('poll1', 'guest1', NOW)
  rememberOwnAnswer('poll1', 'guest2', NOW + 1000)
  expect(readOwnAnswer('poll1', NOW + 2000)).toBe('guest2')
})

it('人の回答を直したとき（keepOther）は、ほかの回答を覚えていれば、入れ替えない。覚えていなければ覚える', () => {
  rememberOwnAnswer('poll1', 'guest1', NOW)
  const onChange = jest.fn()
  const stop = watchOwnAnswer(onChange)
  rememberOwnAnswer('poll1', 'guest2', NOW + 1000, { keepOther: true })
  expect(readOwnAnswer('poll1', NOW + 2000)).toBe('guest1')
  expect(onChange).not.toHaveBeenCalled()
  stop()
  // 自分の回答を直したときは、覚えた時刻が新しくなる
  rememberOwnAnswer('poll1', 'guest1', NOW + 89 * DAY, { keepOther: true })
  expect(readOwnAnswer('poll1', NOW + 90 * DAY)).toBe('guest1')
  // 何も覚えていないとき・覚えた分が古くなったときは、直した回答を覚える
  rememberOwnAnswer('poll2', 'guest3', NOW, { keepOther: true })
  expect(readOwnAnswer('poll2', NOW)).toBe('guest3')
  rememberOwnAnswer('poll2', 'guest4', NOW + 90 * DAY, { keepOther: true })
  expect(readOwnAnswer('poll2', NOW + 90 * DAY)).toBe('guest4')
})

it('90日たつ直前までは使い、90日たったら使わない', () => {
  rememberOwnAnswer('poll1', 'guest1', NOW)
  expect(readOwnAnswer('poll1', NOW + 90 * DAY - 1)).toBe('guest1')
  expect(readOwnAnswer('poll1', NOW + 90 * DAY)).toBeNull()
})

it.each([
  ['読めない文字', '{'],
  ['空', ''],
  ['null', 'null'],
  ['回答の番号が文字でない', JSON.stringify({ id: 1, savedAt: NOW })],
  ['時刻が数字でない', JSON.stringify({ id: 'guest1', savedAt: '2026-12-31' })],
  ['時刻が無い', JSON.stringify({ id: 'guest1' })],
])('壊れた値（%s）は、使わない', (_label, raw) => {
  localStorage.setItem(KEY, raw)
  expect(readOwnAnswer('poll1', NOW)).toBeNull()
})

it('覚えるときに、古くなった分と壊れた分を消す。まだ使える分と、ほかの用途のものは残す', () => {
  rememberOwnAnswer('old', 'guest-old', NOW - 90 * DAY)
  rememberOwnAnswer('fresh', 'guest-fresh', NOW - 89 * DAY)
  localStorage.setItem('bold-answered:broken', '{')
  localStorage.setItem('bold-other', 'x')
  rememberOwnAnswer('poll1', 'guest1', NOW)
  expect(Object.keys(localStorage).sort()).toEqual(['bold-answered:fresh', 'bold-answered:poll1', 'bold-other'])
})

it('ブラウザが保存を断っても、止まらない。覚えていないものとして動く', () => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError')
  })
  expect(() => rememberOwnAnswer('poll1', 'guest1', NOW)).not.toThrow()
  jest.restoreAllMocks()
  expect(readOwnAnswer('poll1', NOW)).toBeNull()
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('SecurityError')
  })
  expect(readOwnAnswer('poll1', NOW)).toBeNull()
})

it('覚えたら、見ている側に知らせる。やめたあとは知らせない', () => {
  const onChange = jest.fn()
  const stop = watchOwnAnswer(onChange)
  rememberOwnAnswer('poll1', 'guest1', NOW)
  expect(onChange).toHaveBeenCalledTimes(1)
  stop()
  rememberOwnAnswer('poll1', 'guest2', NOW)
  expect(onChange).toHaveBeenCalledTimes(1)
})
