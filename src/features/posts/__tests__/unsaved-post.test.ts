/** @jest-environment jsdom */
import { isSavedPage, loadUnsavedPost, removeUnsavedPost, removeUnsavedPosts, saveUnsavedPost, type UnsavedPost } from '../unsaved-post'

const NOW = Date.parse('2026-12-27T00:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const place = { userId: 'u1', target: 'new', version: null }
const post: UnsavedPost = {
  title: '定期練習',
  content: '楽しかった',
  youtubeUrls: [],
  images: ['https://example.com/a.webp'],
  videos: [{ name: 'videoUrls', url: 'https://example.com/a.mp4', posterUrl: null }],
  participantIds: ['u1'],
}

/** 端末に残っている書きかけ */
const kept = () => Object.keys(localStorage).filter((key) => key.startsWith('bold-post:'))

beforeEach(() => {
  localStorage.clear()
  // フォームを開いた状態から始める
  loadUnsavedPost(place, NOW)
})

it('残した内容を、そのまま読める。消したら読めない', () => {
  saveUnsavedPost(place, post, NOW)
  expect(loadUnsavedPost(place, NOW + 1000)).toEqual(post)
  removeUnsavedPost(place)
  expect(loadUnsavedPost(place, NOW + 1000)).toBeNull()
})

it('新しい報告・予定から作る報告・編集は、別々に残る', () => {
  saveUnsavedPost(place, post, NOW)
  expect(loadUnsavedPost({ ...place, target: 'activity-s1' }, NOW)).toBeNull()
  expect(loadUnsavedPost({ ...place, target: 'p1', version: 'v1' }, NOW)).toBeNull()
  expect(loadUnsavedPost(place, NOW)).toEqual(post)
})

it('14日たったものと、そのあとに報告が更新されたものは使わず、消す', () => {
  const editing = { ...place, target: 'p1', version: 'v1' }
  saveUnsavedPost(place, post, NOW)
  saveUnsavedPost(editing, post, NOW)
  expect(loadUnsavedPost(place, NOW + 14 * DAY - 1)).toEqual(post)
  expect(loadUnsavedPost(place, NOW + 14 * DAY)).toBeNull()
  expect(loadUnsavedPost({ ...editing, version: 'v2' }, NOW)).toBeNull()
  expect(localStorage).toHaveLength(0)
})

it('同じ端末で別の人が使ったら、前の人の書きかけを消す。ほかの設定は消さない', () => {
  localStorage.setItem('theme', 'purple')
  saveUnsavedPost(place, post, NOW)
  expect(loadUnsavedPost({ ...place, userId: 'u2' }, NOW)).toBeNull()
  expect(loadUnsavedPost(place, NOW)).toBeNull()
  expect(localStorage.getItem('theme')).toBe('purple')
})

it('ログアウトでは、すべて消す', () => {
  saveUnsavedPost(place, post, NOW)
  saveUnsavedPost({ ...place, target: 'p1', version: 'v1' }, post, NOW)
  removeUnsavedPosts(NOW)
  expect(kept()).toEqual([])
})

it('ログアウトを押したあと、開いたままのフォームからは書き戻さない。次にフォームを開けば、また残る', () => {
  removeUnsavedPosts(NOW)
  saveUnsavedPost(place, post, NOW)
  expect(kept()).toEqual([])
  loadUnsavedPost(place, NOW)
  saveUnsavedPost(place, post, NOW)
  expect(loadUnsavedPost(place, NOW)).toEqual(post)
})

it('ほかのタブでログアウトしたあとも、書き戻さない', () => {
  saveUnsavedPost(place, post, NOW)
  // ほかのタブの部品は、変数を分け合わない。端末に置いたものだけで分かる必要がある
  jest.isolateModules(() => {
    const otherTab = jest.requireActual<typeof import('../unsaved-post')>('../unsaved-post')
    otherTab.removeUnsavedPosts(NOW)
  })
  saveUnsavedPost(place, post, NOW)
  expect(kept()).toEqual([])
})

it('ほかのタブでログアウトして入り直し、新しく書いた分は、開いたままのフォームから消さない', () => {
  jest.isolateModules(() => {
    const otherTab = jest.requireActual<typeof import('../unsaved-post')>('../unsaved-post')
    otherTab.removeUnsavedPosts(NOW)
    otherTab.loadUnsavedPost(place, NOW)
    otherTab.saveUnsavedPost(place, post, NOW)
  })
  removeUnsavedPost(place)
  expect(kept()).toHaveLength(1)
})

it('決まった項目だけを読む。版や状態など、ほかの項目が紛れていても使わない', () => {
  localStorage.setItem('bold-post:u1:new', JSON.stringify({ savedAt: NOW, version: null, post: { ...post, id: 'p9', status: 'published', source: { kind: 'event', id: 'e1' } } }))
  expect(loadUnsavedPost(place, NOW)).toEqual(post)
})

it('保存できたと見なすのは、報告のページへ移ったときだけ', () => {
  const saved = '/posts/cm5abcdefghijklmnopqrstuv'
  expect(isSavedPage(saved, place)).toBe(true)
  for (const other of ['/posts/new', '/posts/drafts', '/posts/videos', `${saved}/edit`, '/posts', '/']) expect(isSavedPage(other, place)).toBe(false)
  // 編集では、その報告のページだけ
  const editing = { ...place, target: 'cm5abcdefghijklmnopqrstuv', version: 'v1' }
  expect(isSavedPage(saved, editing)).toBe(true)
  expect(isSavedPage('/posts/cm5zzzzzzzzzzzzzzzzzzzzzz', editing)).toBe(false)
})

it.each(['{', '1', JSON.stringify({ savedAt: NOW, version: null, post: { title: 1 } }), JSON.stringify({ savedAt: NOW, version: null, post: { ...post, videos: [null] } }), JSON.stringify({ savedAt: NOW, version: null, post: { ...post, videos: [{ name: 'intent', url: 'publish' }] } })])('壊れた値（%s）では止まらず、使わない', (value) => {
  localStorage.setItem('bold-post:u1:new', value)
  expect(loadUnsavedPost(place, NOW)).toBeNull()
})

it('端末に残せない設定でも、止まらない', () => {
  const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  expect(() => saveUnsavedPost(place, post, NOW)).not.toThrow()
  setItem.mockRestore()
})
