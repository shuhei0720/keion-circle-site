import { createHash } from 'node:crypto'
import fs from 'node:fs'
import clips from '../clips.json'
import { ADMIN_TOPICS, ASSISTANT_ADMIN_TOPIC, ASSISTANT_TOPIC, MEMBER_TOPICS, SITE_ADMIN_TOPICS } from '../guide.content'
import { clipUrl, stepAt, type Clip } from '../guide.logic'

describe('使い方の動画の、いまの手順', () => {
  const clip: Clip = { version: 'abcd1234', seconds: 10, steps: [{ step: 2, at: 0 }, { step: 4, at: 6 }] }

  it.each([
    [0, 2],
    [5.9, 2],
    [6, 4],
    [10, 4],
  ])('%p 秒 → 手順 %p', (time, expected) => expect(stepAt(clip, time)).toBe(expected))

  it('撮り直したら URL が変わるように、印を付ける', () => expect(clipUrl('posts', clip, 'mp4')).toBe('/guide-clips/posts.mp4?v=abcd1234'))
})

describe('撮った動画と、手順の文', () => {
  const topics = [...MEMBER_TOPICS, ASSISTANT_TOPIC, ...ADMIN_TOPICS, ASSISTANT_ADMIN_TOPIC, ...SITE_ADMIN_TOPICS]

  it('どの項目にも動画がある', () => expect(topics.map(({ id }) => id).filter((id) => !(id in clips))).toEqual([]))

  // 手順の文を足し引きしたときに、動画の番号とずれたまま出さない
  it.each(Object.entries(clips as Record<string, Clip>))('%s: 手順の番号が文の数を超えず、時刻の順に並び、撮った動画と同じ版になっている', (name, { version, seconds, steps }) => {
    const topic = topics.find(({ id }) => id === name)
    expect(topic).toBeDefined()
    expect(steps[0].at).toBe(0)
    for (const [index, { step, at }] of steps.entries()) {
      expect(topic!.steps[step - 1]).toBeDefined()
      if (index > 0) expect(at).toBeGreaterThan(steps[index - 1].at)
      expect(at).toBeLessThan(seconds)
    }
    expect(createHash('sha256').update(fs.readFileSync(`public/guide-clips/${name}.mp4`)).digest('hex').slice(0, 8)).toBe(version)
    for (const extension of ['mp4', 'webm', 'webp']) expect(fs.existsSync(`public/guide-clips/${name}.${extension}`)).toBe(true)
  })
})
