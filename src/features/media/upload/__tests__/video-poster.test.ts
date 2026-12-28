import { Blob as NodeBlob } from 'node:buffer'
import { probeWithVideoElement } from '../video-poster'

// 動画と canvas は、本物のブラウザにしか無い
class FakeVideo extends EventTarget {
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
  removeAttribute() {}
  load() {
    this.loading = true
  }
}

const fakeCanvas = () => ({
  width: 0,
  height: 0,
  getContext: () => ({ drawImage() {} }),
  // jsdom の Blob には、中身を読む arrayBuffer が無い
  toBlob: (done: (blob: NodeBlob) => void) => done(new NodeBlob(['jpeg'])),
})

it('変換できない動画でも、大きさ・長さと静止画を取り出す', async () => {
  URL.createObjectURL = () => 'blob:a'
  URL.revokeObjectURL = () => {}
  jest.spyOn(document, 'createElement').mockImplementation((tag: string) => (tag === 'video' ? new FakeVideo() : fakeCanvas()) as unknown as HTMLElement)
  expect(await probeWithVideoElement(new File([], 'a.mov'))).toEqual({ width: 1280, height: 720, duration: 10, poster: btoa('jpeg') })
})
