import { Blob as NodeBlob } from 'node:buffer'
import { probeWithVideoElement } from '../video-poster'

// 動画と canvas は、本物のブラウザにしか無い
class FakeVideo extends EventTarget {
  style = { cssText: '' }
  videoWidth = 1280
  videoHeight = 720
  duration = 10
  /** iPhone の Safari と同じく、load() を呼ぶまで、コマの絵が届かない */
  loading = false
  set src(_url: string) {
    queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
  }
  set currentTime(_seconds: number) {
    if (this.loading) queueMicrotask(() => this.dispatchEvent(new Event('seeked')))
  }
  setAttribute() {}
  removeAttribute() {}
  load() {
    this.loading = true
  }
  remove() {
    placed.delete(this)
  }
}

/** 画面に置いてある動画。置いていない動画からは、絵を取り出せないブラウザがある */
const placed = new Set<unknown>()

function fakeCanvas() {
  let drawn = 'まっくろ'
  return {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: (video: unknown) => (drawn = placed.has(video) ? 'jpeg' : drawn) }),
    // jsdom の Blob には、中身を読む arrayBuffer が無い
    toBlob: (done: (blob: NodeBlob) => void) => done(new NodeBlob([drawn])),
  }
}

it('変換できない動画でも、大きさ・長さと静止画を取り出す', async () => {
  jest.spyOn(document.body, 'append').mockImplementation((video) => void placed.add(video))
  URL.createObjectURL = () => 'blob:a'
  URL.revokeObjectURL = () => {}
  jest.spyOn(document, 'createElement').mockImplementation((tag: string) => (tag === 'video' ? new FakeVideo() : fakeCanvas()) as unknown as HTMLElement)
  expect(await probeWithVideoElement(new File([], 'a.mov'))).toEqual({ width: 1280, height: 720, duration: 10, poster: btoa('jpeg') })
  expect(placed.size).toBe(0)
})
