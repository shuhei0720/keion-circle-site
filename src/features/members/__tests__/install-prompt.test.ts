/** 名乗りを決めて、サイトの始まりのファイルだけを読み込む（画面は描かない） */
async function openSite(userAgent: string) {
  jest.resetModules()
  jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  await import('@/instrumentation-client')
  return import('../install-prompt')
}

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/143.0.0.0 Mobile Safari/537.36'

/** Chrome の「追加できる」の合図 */
function offer(prompt: () => Promise<unknown>): void {
  window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt }))
}

afterEach(() => jest.restoreAllMocks())

describe('ホーム画面に追加', () => {
  it('画面の準備より先に出た合図も受け取り、1回だけ確認を出す', async () => {
    const { canInstall, installApp } = await openSite(ANDROID)
    const prompt = jest.fn().mockResolvedValue(undefined)
    offer(prompt)
    expect(canInstall()).toBe(true)
    await installApp()
    await installApp()
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(canInstall()).toBe(false)
  })

  it.each([
    ['NotAllowedError', true],
    ['InvalidStateError', false],
  ])('%s で断られたら、ボタンを残すか: %s', async (name, left) => {
    const { canInstall, installApp } = await openSite(ANDROID)
    offer(() => Promise.reject(new DOMException('refused', name)))
    await installApp()
    expect(canInstall()).toBe(left)
  })

  it('パソコンでは待たない', async () => {
    const { canInstall } = await openSite('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36')
    offer(async () => undefined)
    expect(canInstall()).toBe(false)
  })
})
