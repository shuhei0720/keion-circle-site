// Android の「ホーム画面に追加」（ブラウザの中で動く）。Chrome が出す「追加できる」の合図を取っておき、ボタンを押したときに確認を出す。

type InstallPrompt = Event & { prompt: () => Promise<unknown> }

let waiting: InstallPrompt | null = null
const watchers = new Set<() => void>()

function keep(prompt: InstallPrompt | null) {
  waiting = prompt
  watchers.forEach((watcher) => watcher())
}

/** 合図を待ち始める（src/instrumentation-client.ts）。パソコンでは、追加しても使う場面が少ないので待たない */
export function watchInstallPrompt(): void {
  if (!/Android/.test(navigator.userAgent)) return
  window.addEventListener('beforeinstallprompt', (event) => {
    // Chrome が自分で出す案内を止める
    event.preventDefault()
    keep(event as InstallPrompt)
  })
  window.addEventListener('appinstalled', () => keep(null))
}

export const canInstall = () => waiting !== null

/** 追加できるかどうかが変わったら知らせる。やめるときは、返した関数を呼ぶ */
export function onInstallChange(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => watchers.delete(watcher)
}

/** 追加の確認を出す。合図が無ければ何もしない */
export async function installApp(): Promise<void> {
  const prompt = waiting
  if (!prompt) return
  try {
    await prompt.prompt()
  } catch (err) {
    // ボタンを押してから時間がたっていると断られる。合図はまだ使えるので、残しておく
    if (err instanceof DOMException && err.name === 'NotAllowedError') return
  }
  // 1つの合図で出せるのは1回だけ
  if (waiting === prompt) keep(null)
}
