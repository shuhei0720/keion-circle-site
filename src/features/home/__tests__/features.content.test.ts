import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { MEMBER_TOPICS } from '@/features/guide/guide.content'
import clips from '../clips.json'
import { FEATURES, MORE_FEATURES } from '../features.content'

it('紹介に出す動画がすべて撮ってあり、撮った動画と同じ版になっている', () => {
  expect(FEATURES.map(({ clip }) => clip)).toEqual(Object.keys(clips))
  for (const [name, { version }] of Object.entries(clips)) {
    expect(createHash('sha256').update(fs.readFileSync(`public/guide-clips/${name}.mp4`)).digest('hex').slice(0, 8)).toBe(version)
    for (const extension of ['mp4', 'webm', 'webp']) expect(fs.existsSync(`public/guide-clips/${name}.${extension}`)).toBe(true)
  }
})

it('「ほかにできること」のつなぎ先は、ログインしていない人の使い方のページにある', () => {
  expect(MORE_FEATURES.map(({ id }) => id).filter((id) => !MEMBER_TOPICS.some((topic) => topic.id === id))).toEqual([])
})
