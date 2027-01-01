import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { loginAsAdminRole, loginAsMember, pressAndAgree, uniqueTitle, waitReady } from './helpers'
import { attachOldVideo } from './old-video'
import { test } from './test'

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
/** 写真・動画を選ぶボタン。もとの欄は隠してあるので、押すのはこちら */
const pickButton = (page: Page, noun: '写真' | '動画') => page.getByText(`${noun}を選ぶ`, { exact: true })

/** 落とす写真（小さい PNG。1回に落とす分は、1枚ずつ中身を変える）を、ブラウザの中で用意する */
const photosToDrop = (page: Page, names: string[]) =>
  page.evaluateHandle(async (names) => {
    const transfer = new DataTransfer()
    for (const [index, name] of names.entries()) {
      const canvas = Object.assign(document.createElement('canvas'), { width: 8, height: 8 })
      canvas.getContext('2d')!.fillRect(0, 0, index + 1, 8)
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), 'image/png'))
      transfer.items.add(new File([blob], name, { type: 'image/png' }))
    }
    return transfer
  }, names)

/** 重ねている間の知らせ（dragover）を受けるか。受けない所には落とせず、ブラウザがそのファイルを開く */
const acceptsDrop = (target: HTMLElement) => !target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true }))

/** 横向きに撮った印（Orientation = 6）と、撮影した場所に見立てた印を入れた写真（JPEG の付帯情報は、先頭の2バイトのすぐあとに入る） */
function photoWithPlace(mark: string): Buffer {
  const jpeg = readFileSync(fixture('photo.jpg'))
  const exif = Buffer.concat([Buffer.from('Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0', 'latin1'), Buffer.from(mark)])
  const length = Buffer.alloc(2)
  length.writeUInt16BE(exif.length + 2)
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, exif, jpeg.subarray(2)])
}

/** 撮影した場所の情報を入れた動画（MP4 の付帯情報は、末尾の moov の中の udta に入る） */
function videoWithPlace(place: string): Buffer {
  const box = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(body.length + 8)
    head.write(type, 4, 'latin1')
    return Buffer.concat([head, body])
  }
  const text = Buffer.concat([Buffer.from([0, place.length, 0x15, 0xc7]), Buffer.from(place)])
  const mp4 = readFileSync(fixture('clip.mp4'))
  const moov = mp4.indexOf('moov', 0, 'latin1') - 4
  const body = mp4.subarray(moov + 8, moov + mp4.readUInt32BE(moov))
  // もとからある udta（作ったソフトの名前だけ）は使わない
  const udta = body.indexOf('udta', 0, 'latin1') - 4
  return Buffer.concat([mp4.subarray(0, moov), box('moov', Buffer.concat([body.subarray(0, udta), box('udta', box('\xa9xyz', text))]))])
}

// 写真と動画の保存先は、ローカルの代役（node scripts/dev-storage.js）を使う
test.describe('写真と動画', () => {
  test('写真と動画を付けて公開できる。動画は押すまで読み込まず、報告を消すと保存先からも消える', async ({ page, browserName }) => {
    // 動画の変換を含むため、ほかのテストより時間がかかる
    test.setTimeout(120_000)
    const title = uniqueTitle('写真と動画')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)

    // 写真: 選ぶとすぐ送信され、小さな見本が出る
    const place = 'PLACE-34.69-135.50'
    await page.getByLabel(/^写真を選ぶ/).setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photoWithPlace(place) })
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })

    // 動画: 送信が終わるまで、保存のボタンは押せない
    await page.getByLabel(/^動画を選ぶ/).setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: videoWithPlace(place) })
    await expect(page.getByText(/送信済み（/)).toBeVisible({ timeout: 90_000 })
    await expect(page.getByRole('button', { name: '公開する' })).toBeEnabled()
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()

    // 写真は表示され、リンク先は元の写真（押したときの拡大表示は motion.spec.ts）
    const photoLink = page.getByRole('link', { name: '写真 1 を開く' })
    await expect(photoLink.getByRole('img', { name: '写真 1' })).toBeVisible()
    const photoUrl = await photoLink.getAttribute('href')
    expect(photoUrl).toMatch(/\/event-reports\/.+\.jpg$/)
    const photo = await page.request.get(photoUrl!)
    expect(photo.status()).toBe(200)
    // 撮影した場所は、保存先に送らない（保存先の写真は、URL を知っていればだれでも開ける）
    expect((await photo.body()).includes(place)).toBe(false)

    // 動画は、再生を押すまで読み込まない
    await expect(page.locator('video')).toHaveCount(0)
    await page.getByRole('button', { name: '動画 1を再生する' }).click()
    const video = page.locator('video')
    await expect(video).toHaveCount(1)
    const videoUrl = await video.getAttribute('src')
    expect(videoUrl).toMatch(/\/videos\/\d+-[0-9a-f]+\.mp4$/)
    const stored = await page.request.get(videoUrl!)
    expect(stored.status()).toBe(200)
    expect(stored.headers()['content-type']).toContain('video/mp4')
    if (browserName === 'chromium') {
      // 再生できる形で保存されていて、1回押しただけで進む
      await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.duration), { timeout: 15_000 }).toBeGreaterThan(1.5)
      await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 15_000 }).toBeGreaterThan(0)
      // 変換して送ったときは、撮影した場所を写さない
      expect((await stored.body()).includes(place)).toBe(false)
    }

    // 報告を消すと、写真と動画も保存先から消える（消し忘れが溜まらない）
    await pressAndAgree(page.getByRole('button', { name: 'この報告を削除' }))
    await page.waitForURL('/posts')
    expect((await page.goto(postUrl))?.status()).toBe(404)
    await expect.poll(async () => (await page.request.get(videoUrl!)).status(), { timeout: 15_000 }).toBe(404)
    await expect.poll(async () => (await page.request.get(photoUrl!)).status(), { timeout: 15_000 }).toBe(404)
  })

  test('撮影時の向きの指定を知らない端末でも、写真を作り直して送る（元のファイルを、撮影した場所ごと送らない）', async ({ page }) => {
    // 古い Safari の代わりに、向きの指定を断る
    await page.addInitScript(() => {
      const original = window.createImageBitmap.bind(window)
      window.createImageBitmap = ((image: ImageBitmapSource, options?: ImageBitmapOptions) =>
        options?.imageOrientation === 'from-image' ? Promise.reject(new TypeError('from-image')) : original(image, options)) as typeof window.createImageBitmap
    })
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    const place = 'PLACE-34.69-135.50'
    const [sent] = await Promise.all([
      page.waitForRequest((request) => request.url().includes('/api/media/images') && request.method() === 'POST'),
      page.getByLabel(/^写真を選ぶ/).setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photoWithPlace(place) }),
    ])
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
    const response = await sent.response()
    const { url } = (await response!.json()) as { url: string }
    const photo = await (await page.request.get(url)).body()
    expect(photo.includes(place)).toBe(false)
    // もとの写真は横長。向きを直して保存すると、縦長になる
    const size = await page.evaluate(async (src) => {
      const image = new Image()
      image.src = src
      await image.decode()
      return { width: image.naturalWidth, height: image.naturalHeight }
    }, url)
    expect(size.height).toBeGreaterThan(size.width)
    await page.getByRole('button', { name: '写真 1 を外す' }).click()
  })

  test('送ったあとで外した写真・動画は、保存先に残らない。はじめから付いていた写真は、保存するまで消えない', async ({ page }) => {
    test.setTimeout(120_000)
    const title = uniqueTitle('外した写真')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)

    // 写真を2枚送り、1枚目を外す
    await page.getByLabel(/^写真を選ぶ/).setInputFiles(fixture('photo.jpg'))
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
    await page.getByLabel(/^写真を選ぶ/).setInputFiles(fixture('photo.jpg'))
    await expect(page.getByRole('button', { name: '写真 2 を外す' })).toBeVisible({ timeout: 30_000 })
    const [dropped, kept] = await page.locator('input[type="hidden"][name="images"]').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
    expect((await page.request.get(dropped)).status()).toBe(200)
    await page.getByRole('button', { name: '写真 1 を外す' }).click()
    await expect.poll(async () => (await page.request.get(dropped)).status(), { timeout: 15_000 }).toBe(404)
    expect((await page.request.get(kept)).status()).toBe(200)

    // 動画も、送り終えてから外すと消える
    await page.getByLabel(/^動画を選ぶ/).setInputFiles(fixture('clip.mp4'))
    await expect(page.getByText(/送信済み（/)).toBeVisible({ timeout: 90_000 })
    const videoUrl = await page.locator('input[type="hidden"][name="videoUrls"]').inputValue()
    expect((await page.request.get(videoUrl)).status()).toBe(200)
    await page.getByRole('button', { name: '外す', exact: true }).click()
    await expect.poll(async () => (await page.request.get(videoUrl)).status(), { timeout: 15_000 }).toBe(404)

    // 残した写真で公開する
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()
    await expect(page.getByRole('img', { name: '写真 1' })).toBeVisible()
    await expect(page.getByRole('img', { name: '写真 2' })).toHaveCount(0)

    // 編集画面で、登録済みの写真を外しただけでは（保存するまでは）消えない
    await page.goto(`${postUrl}/edit`)
    // 編集画面にも、元の大きさのままではなく、枠に合わせて小さくした写真を出す（何十枚もあると、スマホで出てこない）
    const thumbnail = page.getByRole('img', { name: '写真 1' })
    // 写真は、近くまで送ってから読み込まれる（参加メンバーの欄の下にあるので、開いただけでは画面から遠い）
    await thumbnail.scrollIntoViewIfNeeded()
    await expect.poll(() => thumbnail.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0 && img.currentSrc.includes('/_next/image'))).toBe(true)
    await page.getByRole('button', { name: '写真 1 を外す' }).click()
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toHaveCount(0)
    await page.waitForTimeout(1500)
    expect((await page.request.get(kept)).status()).toBe(200)
    // 保存せずに離れれば、報告には写真が残ったまま
    await page.goto(postUrl)
    await expect(page.getByRole('img', { name: '写真 1' })).toBeVisible()
    await pressAndAgree(page.getByRole('button', { name: 'この報告を削除' }))
    await page.waitForURL('/posts')
  })

  test('動画の「完了」の応答が届かずにやり直しても、同じ動画として登録される', async ({ page }) => {
    test.setTimeout(120_000)
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    // 完了の依頼を控えておく（あとで、同じ依頼をもう一度送る）
    const completed = page.waitForRequest((request) => request.url().endsWith('/api/media/uploads') && request.postDataJSON()?.action === 'complete')
    await page.getByLabel(/^動画を選ぶ/).setInputFiles(fixture('clip.mp4'))
    const body = (await completed).postDataJSON() as Record<string, unknown>
    await expect(page.getByText(/送信済み（/)).toBeVisible({ timeout: 90_000 })
    const videoUrl = await page.locator('input[type="hidden"][name="videoUrls"]').inputValue()

    // 通信が切れて応答を受け取れなかったブラウザが、同じ依頼をやり直した場合
    const again = await page.request.post('/api/media/uploads', { data: body })
    expect(again.status()).toBe(200)
    expect((await again.json()).url).toBe(videoUrl)
    expect((await page.request.get(videoUrl)).status()).toBe(200)

    // 存在しないアップロードの「完了」は、断られる
    const missing = await page.request.post('/api/media/uploads', { data: { ...body, key: 'videos/1700000000000-0123456789ab.mp4' } })
    expect(missing.status()).toBe(400)

    // 後片付け（保存せずに外す → 保存先から消える）
    await page.getByRole('button', { name: '外す', exact: true }).click()
    await expect.poll(async () => (await page.request.get(videoUrl)).status(), { timeout: 15_000 }).toBe(404)
  })

  test('管理者は、保存済みの動画を軽くできる。元の動画は残り、報告を消すと両方消える', async ({ page }) => {
    test.setTimeout(150_000)
    const title = uniqueTitle('古い動画')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()
    const originalUrl = await attachOldVideo(title, fixture('iphone-spatial.mov'))

    // 一覧から選んで軽くする
    await page.goto('/posts/videos')
    const row = page.getByRole('listitem').filter({ hasText: title })
    await row.getByRole('button', { name: `${title} 動画 1 を軽くする` }).click()
    await expect(row.getByText('軽くしました')).toBeVisible({ timeout: 90_000 })
    // 開き直すと、もう一覧には出ない
    await page.goto('/posts/videos')
    await expect(page.getByRole('heading', { name: '動画の管理' })).toBeVisible()
    await expect(page.getByRole('button', { name: `${title} 動画 1 を軽くする` })).toHaveCount(0)

    // 報告の画面では、新しいほうが再生される。元の動画も残っている
    await page.goto(postUrl)
    await page.getByRole('button', { name: '動画 1を再生する' }).click()
    const lightUrl = (await page.locator('video').getAttribute('src'))!
    expect(lightUrl).toMatch(/\/videos\/\d+-[0-9a-f]+\.mp4$/)
    expect(lightUrl).not.toBe(originalUrl)
    for (const url of [lightUrl, originalUrl]) expect((await page.request.get(url)).status()).toBe(200)
    await pressAndAgree(page.getByRole('button', { name: 'この報告を削除' }))
    await page.waitForURL('/posts')
    for (const url of [lightUrl, originalUrl]) await expect.poll(async () => (await page.request.get(url)).status(), { timeout: 15_000 }).toBe(404)
  })

  test('iPhone の空間オーディオ（ブラウザで読めない2本目の音声）が入った動画も、変換して送れる', async ({ page }) => {
    test.setTimeout(120_000)
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel(/^動画を選ぶ/).setInputFiles(fixture('iphone-spatial.mov'))
    await expect(page.getByText(/送信済み.*変換済み/)).toBeVisible({ timeout: 90_000 })
    const videoUrl = await page.locator('input[type="hidden"][name="videoUrls"]').inputValue()
    // 標準の音声は残り、読めない音声だけが外れている
    const stored = (await (await page.request.get(videoUrl)).body()).toString('latin1')
    expect(stored).toContain('mp4a')
    expect(stored).not.toContain('apac')

    await page.getByRole('button', { name: '外す', exact: true }).click()
    await expect.poll(async () => (await page.request.get(videoUrl)).status(), { timeout: 15_000 }).toBe(404)
  })

  test('メンバーは「動画の管理」を開けない', async ({ page }) => {
    await loginAsMember(page)
    await page.goto('/posts/videos')
    await expect(page.getByRole('heading', { name: '動画の管理' })).toHaveCount(0)
  })

  test('写真でないファイルは断られる', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel(/^写真を選ぶ/).setInputFiles({ name: 'memo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('これは写真ではありません') })
    await expect(page.getByRole('alert').filter({ hasText: 'memo.jpg' })).toBeVisible()
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toHaveCount(0)
  })
})

test('「写真を選ぶ」は、キーボードで止まって開ける。ボタンにファイルを落としても選べる', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'キーボードで止まる所と、ファイルを落とす操作は、パソコンのブラウザで試す')
  // 写真を4枚送る（縮めてから、1枚ずつ）
  test.setTimeout(60_000)
  await loginAsAdminRole(page)
  await page.goto('/posts/new')
  const input = page.getByLabel(/^写真を選ぶ/)
  // 画面の準備の前に選ぶと、選んだものが届かない
  await waitReady(input)
  // 隠してあるのは見た目だけ。Tab で止まり、止まっている間は、見えているボタンに枠が出る
  await input.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  // 選ぶ画面を待つ用意は、キーを押す前に、ブラウザまで届けておく。押すのと同時に用意すると、届く前に選ぶ画面が開くことがあり、
  // 画面の無いブラウザはそれをすぐ閉じるので、待ちが終わらない（キーは、押す前の確かめが無いぶん、クリックより早く届く）
  const opened = page.waitForEvent('filechooser')
  await expect(input).toBeFocused()
  await expect(pickButton(page, '写真')).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Space')
  const chooser = await opened
  await chooser.setFiles(fixture('photo.jpg'))
  await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
  // ブラウザの欄と同じように、落としても選べる。受けるのは、ボタンと、横の補足（補足に落としても、ブラウザがファイルを開かない）
  const hint = page.getByText('複数可', { exact: true })
  expect(await pickButton(page, '写真').evaluate(acceptsDrop)).toBe(true)
  expect(await hint.evaluate(acceptsDrop)).toBe(true)
  await pickButton(page, '写真').dispatchEvent('drop', { dataTransfer: await photosToDrop(page, ['drop.png']) })
  await expect(page.getByRole('button', { name: '写真 2 を外す' })).toBeVisible({ timeout: 30_000 })
  // いくつも選べる欄では、落とした分が全部付く
  await hint.dispatchEvent('drop', { dataTransfer: await photosToDrop(page, ['drop-2.png', 'drop-3.png']) })
  await expect(page.getByRole('button', { name: '写真 4 を外す' })).toBeVisible({ timeout: 30_000 })
})

test('1枚だけ選ぶ欄（メンバーの「AIに頼む」）に写真を2枚落としても、付くのは1枚。落として選ぶと、前の知らせは消える', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'ファイルを落とす操作は、パソコンのブラウザで試す')
  test.setTimeout(60_000)
  await loginAsMember(page)
  await page.goto('/assistant')
  const input = page.getByLabel('写真を選ぶ', { exact: true })
  await waitReady(input)
  // 選んでいる間に、端末がページを捨てて読み込み直したときの知らせを出しておく（印が残ったままの状態を作る）
  const notice = page.getByText('ページが読み込み直されました')
  await page.evaluate(() => window.addEventListener('pagehide', () => sessionStorage.setItem('bold-picking:写真', location.pathname)))
  await page.reload()
  await expect(notice).toBeVisible()
  await pickButton(page, '写真').dispatchEvent('drop', { dataTransfer: await photosToDrop(page, ['first.png', 'second.png']) })
  await expect(notice).toHaveCount(0)
  await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('送信中です')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '写真 2 を外す' })).toHaveCount(0)
  // 2枚目は、送ろうともしていない（送って失敗したものは、名前が残る）
  await expect(page.getByText('second.png')).toHaveCount(0)
})

test('iPhone でなければ、選ばずに閉じても何も出ない', async ({ page, isMobile }) => {
  // 自動テストの「iPhone」では、下の iPhone 用のテストのほうを見る
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }))
  await loginAsAdminRole(page)
  await page.goto('/assistant')
  const input = page.getByLabel('写真を選ぶ', { exact: true })
  // ブラウザの欄（選んだあとも「選択されていません」と出る）は見せず、「写真を選ぶ」のボタンだけを出す
  await expect(pickButton(page, '写真')).toBeVisible()
  expect((await input.boundingBox())!.width).toBeLessThanOrEqual(1)
  const mark = () => page.evaluate(() => sessionStorage.getItem('bold-picking:写真'))
  // 欄が動いていることを、選んでいる間だけ付く印で確かめる。
  // filechooser を待たないと、画面の無いブラウザは選ぶ画面をすぐに閉じ、印も消える
  await expect(async () => {
    await Promise.all([page.waitForEvent('filechooser', { timeout: 5_000 }), isMobile ? pickButton(page, '写真').tap() : pickButton(page, '写真').click()])
    expect(await mark()).toBe('/assistant')
  }).toPass()
  await input.dispatchEvent('cancel')
  expect(await mark()).toBeNull()
  await expect(page.getByText(/届くのを待っています|届いていません/)).toHaveCount(0)
})

test.describe('iPhone で写真を選ぶ', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })

  test('届くまでの間と、届かなかったときに、様子とやり直し方が出る', async ({ page }) => {
    await loginAsAdminRole(page)
    for (const path of ['/assistant', '/posts/new']) {
      await page.goto(path)
      const input = page.getByLabel('写真を選ぶ', { exact: true })
      const waiting = page.getByText('が届くのを待っています')
      const missing = page.getByText('届いていません')
      await expect(page.getByText('選んだあとの待ち時間は')).toBeVisible()
      const [first] = await Promise.all([page.waitForEvent('filechooser'), pickButton(page, '写真').click()])
      expect(first.isMultiple()).toBe(true)
      await expect(waiting).toBeVisible()
      await expect(waiting).toContainText('新しいタブで')
      // iPhone は、取り寄せに失敗したときも、選ぶのをやめたときと同じ知らせを出す
      await input.dispatchEvent('cancel')
      await expect(waiting).toBeHidden()
      await expect(missing).toBeVisible()

      const [second] = await Promise.all([page.waitForEvent('filechooser'), pickButton(page, '写真').click()])
      await expect(missing).toBeHidden()
      await second.setFiles(fixture('photo.jpg'))
      await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
      await expect(waiting).toBeHidden()
      await expect(missing).toBeHidden()
    }

    // 写真が届く前に、動画の欄も押した。iPhone は写真の結果だけを返すので、動画の「待っています」を残さない
    await page.goto('/assistant')
    await expect(page.getByText('選んだあとの待ち時間は')).toBeVisible()
    const [photos] = await Promise.all([page.waitForEvent('filechooser'), pickButton(page, '写真').click()])
    await Promise.all([page.waitForEvent('filechooser'), pickButton(page, '動画').click()])
    await expect(page.getByText('動画が届くのを待っています')).toBeVisible()
    await photos.setFiles(fixture('photo.jpg'))
    await expect(page.getByRole('button', { name: '写真 2 を外す' })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('が届くのを待っています')).toHaveCount(0)
    await page.getByRole('button', { name: '写真 2 を外す' }).click()

    // 届いたもの（はじめに AI の画面で選んだ1枚）があるときに開いて閉じても、届いた分は残る。知らせは、送ったら片付く
    await page.goto('/assistant')
    const input = page.getByLabel('写真を選ぶ', { exact: true })
    await expect(page.getByText('選んだあとの待ち時間は')).toBeVisible()
    const arrived = page.getByRole('button', { name: '写真 1 を外す' })
    await expect(arrived).toBeVisible()
    await input.dispatchEvent('cancel')
    await expect(page.getByText('いまの操作では、写真は届いていません')).toBeVisible()
    await expect(arrived).toBeVisible()
    await page.getByRole('textbox', { name: '頼みたいこと' }).fill('こんにちは')
    await page.getByRole('button', { name: '頼む', exact: true }).click()
    await expect(page.getByRole('log')).toContainText('写真1枚')
    await expect(page.getByText('届いていません')).toHaveCount(0)
  })

  test('動画を選ぶ画面を開くときに、画面を消さないでおく頼みを通しておく（Safari は、押してから5秒を過ぎると断る）', async ({ page }) => {
    await page.addInitScript(() => {
      const calls: string[] = []
      Object.assign(window, { wakeLockCalls: calls })
      Object.defineProperty(navigator, 'wakeLock', {
        value: {
          request: async () => {
            calls.push('request')
            return { release: async () => void calls.push('release') }
          },
        },
      })
    })
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await Promise.all([page.waitForEvent('filechooser'), pickButton(page, '動画').click()])
    await expect.poll(() => page.evaluate(() => (window as unknown as { wakeLockCalls: string[] }).wakeLockCalls)).toEqual(['request', 'release'])
  })

  test('選んでいる間に端末がページを読み込み直したら、選び直すように知らせる。自分で移ったときは知らせない', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/assistant')
    const notice = page.getByText('ページが読み込み直されました')
    // iPhone の説明は、画面が動きはじめてから出る。知らせも同じときに出るので、これを待ってから有無を確かめる
    const started = page.getByText('選んだあとの待ち時間は')
    const openPicker = () => Promise.all([page.waitForEvent('filechooser'), pickButton(page, '写真').click()])

    await openPicker()
    await page.reload()
    await expect(started).toBeVisible()
    await expect(notice).toHaveCount(0)

    await openPicker()
    await page.getByRole('contentinfo').getByRole('link', { name: '使い方' }).click()
    await page.waitForURL('/guide')
    await page.goBack()
    await expect(started).toBeVisible()
    await expect(notice).toHaveCount(0)

    // 端末がページを捨てたときは、ページを離れる知らせが来ない。印が残ったままの状態を作る
    await page.evaluate(() => window.addEventListener('pagehide', () => sessionStorage.setItem('bold-picking:写真', location.pathname)))
    await page.reload()
    await expect(notice).toBeVisible()
    // 選び直しはじめたら消える
    await openPicker()
    await expect(notice).toHaveCount(0)
  })
})
