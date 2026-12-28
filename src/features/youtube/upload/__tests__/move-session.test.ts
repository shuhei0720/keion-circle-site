/** @jest-environment jsdom */
import { forgetMoveSession, removeMoveSessions, savedMoveSession, tidyMoveSessions } from '../move-session'

const NOW = Date.parse('2026-12-28T00:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const [VIDEO, OTHER] = ['https://example.com/a.mp4', 'https://example.com/b.mp4']
const OWNER = { userId: 'user1', channelId: 'UC1' }
const keptUrl = (video = VIDEO, owner = OWNER) => savedMoveSession(video, owner).uploadUrl

beforeEach(() => {
  localStorage.clear()
  tidyMoveSessions([], OWNER)
  jest.useFakeTimers({ now: NOW })
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

it('読み込み直しても、同じ動画の続きから送れる。移し終えたら忘れる', () => {
  const session = savedMoveSession(VIDEO, OWNER)
  expect(session.uploadUrl).toBeNull()
  session.uploadUrl = 'u1'
  expect(keptUrl()).toBe('u1')
  expect(keptUrl(OTHER)).toBeNull()
  session.uploadUrl = null
  expect(keptUrl()).toBeNull()
  expect(localStorage).toHaveLength(0)
})

it('期限は受け口を作ったときから6日。続きを送っても延びない', () => {
  const session = savedMoveSession(VIDEO, OWNER)
  session.uploadUrl = 'u1'
  jest.setSystemTime(NOW + 5 * DAY)
  session.uploadUrl = 'u1'
  jest.setSystemTime(NOW + 6 * DAY - 1)
  expect(keptUrl()).toBe('u1')
  jest.setSystemTime(NOW + 6 * DAY)
  expect(keptUrl()).toBeNull()
})

it.each(['{', '"u1"', JSON.stringify({ ...OWNER, uploadUrl: 1, savedAt: NOW }), JSON.stringify({ ...OWNER, uploadUrl: 'u1' })])('壊れた値は使わない: %s', (value) => {
  localStorage.setItem(`bold-video-move:${VIDEO}`, value)
  expect(keptUrl()).toBeNull()
})

it.each([{ userId: 'user2' }, { channelId: 'UC2' }])('別の人・別のチャンネルの分は使わない: %o', (other) => {
  savedMoveSession(VIDEO, OWNER).uploadUrl = 'u1'
  expect(keptUrl(VIDEO, { ...OWNER, ...other })).toBeNull()
})

it('画面を開くと、もう使わないものだけを消す', () => {
  localStorage.setItem('bold-theme', 'purple')
  const [old, another] = ['https://example.com/old.mp4', 'https://example.com/another.mp4']
  jest.setSystemTime(NOW - 6 * DAY)
  savedMoveSession(old, OWNER).uploadUrl = 'u0'
  jest.setSystemTime(NOW)
  savedMoveSession(VIDEO, OWNER).uploadUrl = 'u1'
  savedMoveSession(OTHER, OWNER).uploadUrl = 'u2'
  savedMoveSession(another, { ...OWNER, userId: 'user2' }).uploadUrl = 'u3'
  tidyMoveSessions([old, VIDEO, another], OWNER)
  expect(Object.keys(localStorage).sort()).toEqual(['bold-theme', `bold-video-move:${VIDEO}`])
})

it('端末の分だけを消しても、開いている画面は続きから送れる', () => {
  const session = savedMoveSession(VIDEO, OWNER)
  session.uploadUrl = 'u1'
  savedMoveSession(OTHER, OWNER).uploadUrl = 'u2'
  forgetMoveSession(VIDEO)
  expect(session.uploadUrl).toBe('u1')
  expect([keptUrl(), keptUrl(OTHER)]).toEqual([null, 'u2'])
})

it('ログアウトするとすべて消し、次に画面を開くまで書き戻さない', () => {
  const session = savedMoveSession(VIDEO, OWNER)
  session.uploadUrl = 'u1'
  removeMoveSessions()
  session.uploadUrl = 'u2'
  expect(localStorage).toHaveLength(0)
  tidyMoveSessions([VIDEO], OWNER)
  session.uploadUrl = 'u3'
  expect(keptUrl()).toBe('u3')
})

it('保存できないブラウザでも、画面を開いている間は続きから送れる', () => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError')
  })
  const session = savedMoveSession(VIDEO, OWNER)
  session.uploadUrl = 'u1'
  expect(session.uploadUrl).toBe('u1')
})
