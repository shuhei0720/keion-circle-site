import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page, type Request } from '@playwright/test'
import sharp from 'sharp'
import { withDatabase } from './database'
import { logOut, loginAsAdminRole, loginAsMember, loginAsSiteAdmin, pressAndAgree, uniqueTitle } from './helpers'
import { attachOldVideo, keepOriginal } from './old-video'
import { test } from './test'
import { resetYouTube } from './youtube-state'

// YouTube と Google の認証は、代役（node scripts/dev-storage.js）を使う。
// つなぐと、動画の送り先がサイト全体で変わるので、ほかのテストが終わってから1つずつ流す（playwright.config.ts）
test.describe.configure({ mode: 'serial' })

const YOUTUBE = 'http://localhost:3901/youtube'

type RemoteVideo = { id: string; snippet: { title: string; description: string }; status: { privacyStatus: string; selfDeclaredMadeForKids: boolean } }

const remoteVideos = async (page: Page): Promise<RemoteVideo[]> => (await page.request.get(`${YOUTUBE}/dev/videos`)).json()

/** 中身は見られないので、ただのデータでよい。cut-once を含む名前は、代役が1回目の送信を途中で切る */
const videoFile = (name: string) => ({ name, mimeType: 'video/mp4', buffer: Buffer.alloc(3 * 1024 * 1024, 7) })

/** 本物の動画（使い方のページのもの）。どのブラウザでも、コマを取り出せる形 */
const realVideo = (name: string) => fileURLToPath(new URL(`../public/guide-clips/${name}.webm`, import.meta.url))

/** 代役の YouTube に付いた、サムネの画像。まだ無ければ null */
async function thumbnailOf(page: Page, id: string): Promise<Buffer | null> {
  const response = await page.request.get(`${YOUTUBE}/dev/thumbnails/${id}`)
  return response.ok() ? response.body() : null
}

/** 20分ほどの動画。短い動画の「1秒の刻み」を 1/100 に書き換えて、長さだけを伸ばす */
function longVideoFile(name: string) {
  const buffer = readFileSync(fileURLToPath(new URL('../public/guide-clips/profile.mp4', import.meta.url)))
  for (const box of ['mvhd', 'mdhd']) {
    const at = buffer.indexOf(box) + 16
    buffer.writeUInt32BE(Math.round(buffer.readUInt32BE(at) / 100), at)
  }
  return { name, mimeType: 'video/mp4', buffer }
}

/** 代役のチャンネルで、15分を超える動画を上げられるか */
const setLongUploads = (page: Page, status: 'allowed' | 'eligible') => page.request.post(`${YOUTUBE}/dev/long-uploads/${status}`)

async function connect(page: Page): Promise<void> {
  await page.goto('/posts/videos')
  await page.getByRole('button', { name: 'YouTube とつなぐ' }).click()
  await expect(page.getByText('YouTube とつなぎました')).toBeVisible()
  await expect(page.getByText('接続中のチャンネル: 開発用チャンネル')).toBeVisible()
}

/** YouTube へ送る「動画を選ぶ」の欄。送り先は、ボタンの横の補足に出ている */
async function youtubePicker(page: Page): Promise<Locator> {
  const picker = page.getByLabel('動画を選ぶ', { exact: true })
  await expect(picker).toHaveAccessibleDescription(/^YouTube に限定公開で上がります/)
  return picker
}

async function sendVideo(page: Page, name: string): Promise<void> {
  await (await youtubePicker(page)).setInputFiles(videoFile(name))
  await expect(page.getByText(/送信済み（3\.0MB）/)).toBeVisible({ timeout: 30_000 })
}

test.describe('YouTube の限定公開に動画を置く', () => {
  test.beforeEach(async ({ page }) => {
    await resetYouTube()
    // 静止画は外のサイトにあるので、取りに行かない
    await page.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404 }))
  })
  test.afterAll(resetYouTube)

  test('つなぐ→動画を選んで公開→題名を変える→外す、がサイトだけでできる。途中で切れても続きから送る', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsSiteAdmin(page)
    await connect(page)

    const title = uniqueTitle('YouTube の動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await sendVideo(page, 'cut-once.mp4')
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()
    await expect(page.getByRole('button', { name: 'YouTube の動画 1を再生する' })).toBeVisible()

    // 限定公開で上がり、題名が報告の題名になる
    const mine = async (name: string) => (await remoteVideos(page)).find((video) => video.snippet.title === name)
    await expect.poll(() => mine(title), { timeout: 15_000 }).toMatchObject({ status: { privacyStatus: 'unlisted', selfDeclaredMadeForKids: false }, snippet: { description: `活動報告: ${postUrl}` } })
    const { id } = (await mine(title))!

    // 動画の管理から、報告へ行ける。報告に付いている動画は、ここからは消せない
    await page.goto('/posts/videos')
    // 中身の無い動画なので、「サムネの無い動画」の一覧にも出る。長さが出るのは、YouTube の動画の一覧
    const row = page.getByRole('listitem').filter({ hasText: title }).filter({ hasText: '1:05' })
    await expect(row).toBeVisible()
    await expect(row.getByRole('button')).toHaveCount(0)
    await row.getByRole('link', { name: `${title} を編集` }).click()

    // 題名を変えると、YouTube の題名も変わる。手で貼った URL とは別の欄に出る
    await expect(page.getByText('登録済みの動画 1')).toBeVisible()
    await expect(page.getByLabel('YouTube の URL')).toHaveValue('')
    await page.getByLabel('題名').fill(`${title} 改`)
    await page.getByLabel('YouTube の URL').fill('https://youtu.be/dQw4w9WgXcQ')
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(postUrl)
    await expect(page.getByRole('button', { name: /^YouTube の動画 \dを再生する$/ })).toHaveCount(2)
    await expect.poll(async () => (await mine(`${title} 改`))?.id, { timeout: 15_000 }).toBe(id)

    // 外すと YouTube からも消える。手で貼った動画は残る
    await page.goto(`${postUrl}/edit`)
    await expect(page.getByLabel('YouTube の URL')).toHaveValue('https://youtu.be/dQw4w9WgXcQ')
    await page.getByRole('button', { name: '外す', exact: true }).click()
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(postUrl)
    await expect(page.getByRole('button', { name: /^YouTube の動画 \dを再生する$/ })).toHaveCount(1)
    await expect.poll(async () => (await remoteVideos(page)).some((video) => video.id === id), { timeout: 15_000 }).toBe(false)
  })

  test('上げた直後に、YouTube が目印のタグをまだ返さなくても、少し待って動画が付く', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await connect(page)

    const title = uniqueTitle('出そろう前の動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    const registers: number[] = []
    page.on('response', (response) => {
      const asked = response.url().endsWith('/api/youtube/uploads') ? (response.request().postDataJSON() as { action?: string } | null) : null
      if (asked?.action === 'register') registers.push(response.status())
    })
    // bare-once を含む名前は、代役が1回目だけタグの無い形で返す（2026-12-31 に本番で起きた形）
    await sendVideo(page, 'bare-once.mp4')
    await expect(page.getByText('このサイトから上げた動画ではありません')).toHaveCount(0)
    // 1回目は「まだ」と答えて、画面が頼み直している
    expect(registers).toEqual([503, 200])
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('button', { name: 'YouTube の動画 1を再生する' })).toBeVisible()
    // このサイトの動画として記録されている（題名が、報告の題名に直る）
    await expect.poll(async () => (await remoteVideos(page)).some((video) => video.snippet.title === title), { timeout: 15_000 }).toBe(true)
  })

  test('通知をオンにした端末では、動画を分けて送る。途中で切れても続きから送る', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsSiteAdmin(page)
    await connect(page)
    // 通知をオンにすると入る sw.js。次に開いた画面から効く
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js')
      await navigator.serviceWorker.ready
    })
    await page.goto('/posts/new')
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)

    const size = 33 * 1024 * 1024
    const ranges: (string | undefined)[] = []
    page.on('request', (request) => {
      if (request.method() === 'PUT') ranges.push(request.headers()['content-range'])
    })
    await (await youtubePicker(page)).setInputFiles({ name: 'cut-once.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(size, 7) })
    await expect(page.getByText(/送信済み（33\.0MB）/)).toBeVisible({ timeout: 60_000 })
    // 1回目は途中で切れる。届いた所の続きから、32MB までずつ送る
    const pieces = ranges.map((range) => /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range ?? '')!.slice(1).map(Number))
    expect(pieces[0]).toEqual([0, 32 * 1024 * 1024 - 1, size])
    expect(pieces.length).toBeGreaterThan(1)
    expect(pieces.at(-1)![1]).toBe(size - 1)
    expect(Math.max(...pieces.map(([from, end]) => end - from + 1))).toBe(32 * 1024 * 1024)
  })

  test('15分を超える動画は、チャンネルの電話番号の確認が済んでいなければ、送る前に止める', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await setLongUploads(page, 'eligible')
    try {
      await connect(page)
      await expect(page.getByText('15分を超える動画は、チャンネルの電話番号の確認が済むまで上げられません')).toBeVisible()
      await expect(page.getByRole('link', { name: 'YouTube の確認の画面' })).toHaveAttribute('href', 'https://www.youtube.com/verify')
      const before = (await remoteVideos(page)).length

      await page.goto('/posts/new')
      const picker = await youtubePicker(page)
      await picker.setInputFiles(longVideoFile('long.mp4'))
      await expect(page.getByText('15分を超える動画は、チャンネルの電話番号の確認が済むまで上げられません')).toBeVisible()
      expect(await remoteVideos(page)).toHaveLength(before)
      // 短い動画は送れる。確認が済めば、長い動画も送れる
      await sendVideo(page, 'short.mp4')
      await setLongUploads(page, 'allowed')
      await picker.setInputFiles(longVideoFile('long.mp4'))
      await expect(page.getByText(/^送信済み/)).toHaveCount(2, { timeout: 30_000 })
      await page.goto('/posts/videos')
      await expect(page.getByText('接続中のチャンネル')).toBeVisible()
      await expect(page.getByText(/15分を超える動画は/)).toHaveCount(0)
    } finally {
      await setLongUploads(page, 'allowed')
    }
  })

  test('保存しなかった動画は、動画の管理から消せる。報告を消すと、付いている動画も消える', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsSiteAdmin(page)
    await connect(page)

    // 送ったまま、保存せずに離れる
    const file = `わすれもの${Date.now()}`
    await page.goto('/posts/new')
    await sendVideo(page, `${file}.mp4`)
    await page.goto('/posts/videos')
    const row = page.getByRole('listitem').filter({ hasText: file })
    await expect(row).toContainText('どの報告にも付いていません')
    // 消えたのに返事だけが届かなくても、エラー画面に変わらない。もう一度押せば、一覧から消える
    const remove = row.getByRole('button', { name: `${file} を YouTube から消す` })
    await page.route('**/posts/videos', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      await route.fetch()
      await route.abort('connectionreset')
    })
    await pressAndAgree(remove)
    await expect(row.getByRole('alert')).toContainText('通信が切れて')
    await page.unroute('**/posts/videos')
    await pressAndAgree(remove)
    await expect(row).toHaveCount(0)
    expect((await remoteVideos(page)).some((video) => video.snippet.title === file)).toBe(false)

    // 下書きの間は、YouTube の題名をファイル名のままにする
    const title = `消す報告の動画${Date.now()}`
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(uniqueTitle('消す報告'))
    await sendVideo(page, `${title}.mp4`)
    await page.getByRole('button', { name: '下書き保存' }).click()
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    expect((await remoteVideos(page)).some((video) => video.snippet.title === title)).toBe(true)
    await pressAndAgree(page.getByRole('button', { name: 'この報告を削除' }))
    await page.waitForURL('/posts')
    await expect.poll(async () => (await remoteVideos(page)).some((video) => video.snippet.title === title), { timeout: 15_000 }).toBe(false)
  })

  test('つないでいれば、曲の候補を押したときに、動画も探して入れる', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await connect(page)
    const { id } = await withDatabase((prisma) => prisma.songPoll.create({ data: { title: uniqueTitle('動画も入る曲') }, select: { id: true } }))
    await page.goto(`/songs/${id}`)
    await page.getByLabel('曲名', { exact: true }).fill('ほうかご')
    await page.getByRole('option', { name: /^放課後リフレイン/ }).click()
    await expect(page.getByLabel('動画の URL')).toHaveValue('https://www.youtube.com/watch?v=devsearch00')
    await expect(page.getByLabel('入れた動画').locator('option')).toHaveText(['放課後リフレイン 架空バンド & 公式（開発用チャンネル）', '放課後リフレイン 架空バンド & ライブ（開発用チャンネル）'])
  })

  test('鍵が切れたら、つなぎ直すまで動画を選べない。接続を切ると、元の送り方に戻る', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await connect(page)

    const left = `残した動画${Date.now()}`
    await page.goto('/posts/new')
    await sendVideo(page, `${left}.mp4`)
    // 手が止まってから少しあとに、書きかけとして残る
    await expect.poll(() => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('bold-post:'))?.[1] ?? '')).toContain('watch?v=')

    await page.request.post(`${YOUTUBE}/dev/revoke`)
    await page.goto('/posts/new')
    // 書きかけの続きが出るときに、入力欄が作り直される。その前に選んだ動画は消える
    await expect(page.getByText('書きかけの続きです。')).toBeVisible()
    await (await youtubePicker(page)).setInputFiles(videoFile('b.mp4'))
    await expect(page.getByText('YouTube との接続が切れています。', { exact: false }).first()).toBeVisible()
    await page.reload()
    await expect(page.getByLabel(/^動画を選ぶ/)).toHaveCount(0)
    await expect(page.getByText('YouTube との接続が切れているため、動画を上げられません')).toBeVisible()

    // 切れている間は、消すボタンを出さない（YouTube に頼めないため）
    await page.goto('/posts/videos')
    const row = page.getByRole('listitem').filter({ hasText: left })
    await expect(row).toContainText('どの報告にも付いていません')
    await expect(row.getByRole('button')).toHaveCount(0)
    // つなぎ直せないときのために、切って元の送り方に戻すこともできる
    await expect(page.getByRole('button', { name: '接続を切る' })).toBeVisible()
    await page.getByRole('button', { name: 'YouTube とつなぎ直す' }).click()
    await expect(page.getByText('YouTube とつなぎました')).toBeVisible()
    await pressAndAgree(page.getByRole('button', { name: '接続を切る' }))
    await expect(page.getByRole('button', { name: 'YouTube とつなぐ' })).toBeVisible()
    await expect(page.getByText('YouTube とつなぎました')).toHaveCount(0)
    await page.goto('/posts/new')
    // つないでいなければ、サイトの保存先へ送る欄になる（補足に YouTube と出ない）
    await expect(page.getByText('動画を選ぶ', { exact: true })).toBeVisible()
    await expect(page.getByLabel('動画を選ぶ', { exact: true })).toHaveAccessibleDescription('長い動画も可')
  })

  test('サイトに保存した動画を移すと、報告の動画が入れ替わる。元の動画は、確かめてから消す', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsSiteAdmin(page)
    const title = uniqueTitle('移す動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()
    const originalUrl = await attachOldVideo(title, fileURLToPath(new URL('./fixtures/iphone-spatial.mov', import.meta.url)))
    await connect(page)

    const row = page.getByRole('listitem').filter({ hasText: `${title} の動画 1` })
    await row.getByRole('button', { name: `${title} 動画 1 を移す` }).click()
    await expect(row.getByText('移しました')).toBeVisible({ timeout: 30_000 })
    expect((await remoteVideos(page)).find((video) => video.snippet.title === title)).toMatchObject({ status: { privacyStatus: 'unlisted' }, snippet: { description: `活動報告: ${postUrl}` } })

    // YouTube の処理が終わったことを画面が確かめ、報告を入れ替える。元の動画はまだ残っている
    // サムネ用の写真を取り終わるまでは、消すボタンを出さない
    const makeThumbnail = page.getByRole('button', { name: `${title} 動画 1 を付ける` })
    const removeOriginals = page.getByRole('button', { name: '元の動画を消す（1本）' })
    await expect(makeThumbnail).toBeVisible({ timeout: 40_000 })
    await expect(removeOriginals).toHaveCount(0)
    await makeThumbnail.click()
    await expect(page.getByText('付けました')).toBeVisible({ timeout: 45_000 })
    await expect(removeOriginals).toBeVisible({ timeout: 30_000 })
    expect((await page.request.get(originalUrl)).status()).toBe(200)
    await pressAndAgree(removeOriginals)
    await expect.poll(async () => (await page.request.get(originalUrl)).status(), { timeout: 15_000 }).toBe(404)
    await expect(page.getByText('元の動画がサイトに残っています')).toHaveCount(0)

    await page.goto(postUrl)
    await expect(page.getByRole('button', { name: 'YouTube の動画 1を再生する' })).toBeVisible()
    await expect(page.getByRole('button', { name: '動画 1を再生する', exact: true })).toHaveCount(0)
  })

  test('動画を上げて公開すると、サムネが付く。写真を選び直すと、付け替わる', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsSiteAdmin(page)
    await connect(page)
    const title = uniqueTitle('サムネの動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await (await youtubePicker(page)).setInputFiles(realVideo('attendance'))
    await expect(page.getByText(/^送信済み/)).toBeVisible({ timeout: 45_000 })
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)

    const find = async () => (await remoteVideos(page)).find((video) => video.snippet.title === title)?.id
    await expect.poll(find, { timeout: 15_000 }).toBeTruthy()
    const id = (await find())!
    await expect.poll(() => thumbnailOf(page, id), { timeout: 20_000 }).not.toBeNull()
    const first = (await thumbnailOf(page, id))!
    expect(await sharp(first).metadata()).toMatchObject({ format: 'jpeg', width: 1920, height: 1080 })
    // 下の帯は紫
    const colorAt = async (left: number, top: number) => [...(await sharp(first).extract({ left, top, width: 1, height: 1 }).raw().toBuffer())]
    const [red, green, blue] = await colorAt(1900, 1060)
    expect([Math.abs(red - 109), Math.abs(green - 63), Math.abs(blue - 196)].every((gap) => gap < 8)).toBe(true)

    await page.goto('/posts/videos')
    const change = page.getByRole('link', { name: `${title} のサムネを変える` })
    await expect(change).toBeVisible()
    await expect(page.getByRole('button', { name: `${title} 動画 1 を付ける` })).toHaveCount(0)
    await change.click()
    const now = page.getByRole('img', { name: `いまのサムネ: ${title}` })
    await expect(now).toHaveJSProperty('naturalWidth', 1920)
    const before = await now.getAttribute('src')
    await page.getByRole('button', { name: 'この動画の写真 3に変える' }).click()
    await expect(page.getByText('変えました')).toBeInViewport({ ratio: 1, timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'この動画の写真 3（いまの写真）' })).toBeDisabled()
    await expect(now).not.toHaveAttribute('src', before!)
    const second = (await thumbnailOf(page, id))!
    expect(second.equals(first)).toBe(false)

    // YouTube の上限でも、写真は変わる。YouTube には、あとで付く
    await page.request.post(`${YOUTUBE}/dev/refuse/${id}`)
    await page.getByRole('button', { name: 'この動画の写真 1に変える' }).click()
    await expect(page.getByText('YouTube のほうは 毎日 朝4時ごろの処理で変わります', { exact: false })).toBeInViewport({ ratio: 1, timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'この動画の写真 1（いまの写真）' })).toBeDisabled()
    expect((await thumbnailOf(page, id))!.equals(second)).toBe(true)
  })

  test('すでに YouTube にある動画にも、「動画の管理」からまとめて付けられる', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsSiteAdmin(page)
    await connect(page)
    // 1本は中身の無い動画（元の動画も無いので、YouTube のコマから取る）、もう1本は元の動画がサイトに残っている動画
    const title = uniqueTitle('前からある動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await sendVideo(page, 'a.mp4')
    await sendVideo(page, 'b.mp4')
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const ids = async () => (await remoteVideos(page)).filter((video) => video.snippet.title.startsWith(title)).map((video) => video.id)
    await expect.poll(async () => (await ids()).length, { timeout: 15_000 }).toBe(2)
    const [first, second] = await ids()
    // 上げたばかりの動画は、YouTube のコマがまだ小さいので取らない
    await withDatabase((prisma) => prisma.youTubeVideo.update({ where: { id: first }, data: { createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000) } }))
    const original = await keepOriginal(second, realVideo('attendance'))

    await page.goto('/posts/videos')
    // 読み込みの途中で中止した分は、「途切れた」に数えない
    await page.route(original, () => new Promise<void>(() => {}))
    await page.getByRole('button', { name: `${title} 動画 2 を付ける` }).click()
    await page.getByRole('button', { name: '中止', exact: true }).click()
    // 元の動画の読み込みが、1回目は途切れる
    await page.route(original, (route) => route.abort())
    // 前のテストの動画も代役に残っているので、全部で何本かは決まらない
    const rows = page.getByRole('listitem').filter({ hasText: `${title} の動画` })
    await expect(rows).toHaveCount(2)
    // 1本目は、写真を取ったあとで YouTube の上限に当たる。残りの動画も続けて試す
    await page.request.post(`${YOUTUBE}/dev/refuse/${first}`)
    const size = page.viewportSize()!
    await page.setViewportSize({ width: size.width, height: 300 })
    await page.getByRole('button', { name: /^すべて付ける（\d+本）$/ }).click()
    // 一覧の下のほうを見ている間に終わっても、知らせに気づける
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(rows.nth(0).getByText('写真は取りました', { exact: false })).toBeVisible({ timeout: 45_000 })
    await expect(rows.nth(0).getByRole('alert')).toHaveCount(0)
    await expect(rows.nth(1).getByText('元の動画を読み込めませんでした', { exact: false })).toBeVisible({ timeout: 20_000 })
    const limited = page.getByRole('status').filter({ hasText: 'YouTube の上限で、いまはここまでです' })
    await expect(limited).toBeInViewport({ ratio: 1 })
    await page.setViewportSize(size)
    // 2本目は、写真を取らないと自動では付かない
    await expect(limited).toContainText('写真を取った1本は、毎日 朝4時ごろに自動で付きます')
    await expect(limited).not.toContainText('閉じてかまいません')
    await page.getByRole('button', { name: `${title} 動画 1 を付ける` }).click()
    await expect(rows.nth(0).getByText('付けました')).toBeVisible({ timeout: 45_000 })
    await expect(limited).toHaveCount(0)
    await page.unroute(original)
    // 写真を取ったあとで、YouTube に断られる
    await page.request.post(`${YOUTUBE}/dev/refuse/${second}`)
    await page.getByRole('button', { name: `${title} 動画 2 を付ける` }).click()
    await expect(rows.nth(1).getByText('写真は取りました', { exact: false })).toBeVisible({ timeout: 45_000 })
    await expect(rows.nth(1).getByRole('alert')).toHaveCount(0)
    await expect(limited).toBeInViewport({ ratio: 1 })
    // 写真は取り終えているので、押し直しても、元の動画は読み直さない
    await expect(page.getByRole('link', { name: `${title} 2 のサムネを変える` })).toBeVisible()
    let reads = 0
    await page.route(original, (route) => {
      reads += 1
      return route.continue()
    })
    await page.getByRole('button', { name: `${title} 動画 2 を付ける` }).click()
    await expect(rows.nth(1).getByText('付けました')).toBeVisible({ timeout: 45_000 })
    await expect(limited).toHaveCount(0)
    expect(reads).toBe(0)
    for (const id of [first, second]) expect(await sharp((await thumbnailOf(page, id))!).metadata()).toMatchObject({ width: 1920, height: 1080 })
    const photos = async (id: string) => withDatabase(async (prisma) => (await prisma.youTubeVideo.findUniqueOrThrow({ where: { id } })).photoUrls.length)
    // YouTube のコマは3枚。元の動画からは6枚取れる
    expect([await photos(first), await photos(second)]).toEqual([3, 6])
    await page.reload()
    await expect(page.getByRole('link', { name: `${title} 1 のサムネを変える` })).toBeVisible()
    await expect(rows).toHaveCount(0)
  })

  test('サムネを付けている途中で電波や接続が切れても、画面は残り、残りの動画も元の動画から写真を取る', async ({ page }) => {
    test.setTimeout(120_000)
    await loginAsSiteAdmin(page)
    await connect(page)
    const title = uniqueTitle('途中で切れる動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    for (const name of ['a.mp4', 'b.mp4', 'c.mp4']) {
      await (await youtubePicker(page)).setInputFiles(videoFile(name))
      await expect(page.getByText(/送信済み（3\.0MB）/)).toHaveCount(['a.mp4', 'b.mp4', 'c.mp4'].indexOf(name) + 1, { timeout: 30_000 })
    }
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const ids = async () => (await remoteVideos(page)).filter((video) => video.snippet.title.startsWith(title)).map((video) => video.id)
    await expect.poll(async () => (await ids()).length, { timeout: 15_000 }).toBe(3)
    const mine = await ids()
    // YouTube のコマからも取れるだけの時間が経っている
    await withDatabase((prisma) => prisma.youTubeVideo.updateMany({ where: { id: { in: mine } }, data: { createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000) } }))
    for (const id of mine) await keepOriginal(id, realVideo('attendance'))

    await page.goto('/posts/videos')
    const rows = page.getByRole('listitem').filter({ hasText: `${title} の動画` })
    await expect(rows).toHaveCount(3)
    // 写真を渡すところで、電波が切れる
    await page.route('**/api/youtube/uploads', async (route) => {
      await page.context().setOffline(true)
      await route.abort()
    })
    await page.getByRole('button', { name: `${title} 動画 1 を付ける` }).click()
    await expect(rows.first().getByText('サーバーに接続できませんでした', { exact: false })).toBeVisible({ timeout: 45_000 })
    await page.unroute('**/api/youtube/uploads')
    await page.context().setOffline(false)

    // 電波は戻ったが、YouTube との接続が切れた
    await page.request.post(`${YOUTUBE}/dev/revoke`)
    await page.getByRole('button', { name: /^すべて付ける（\d+本）$/ }).click()
    for (const index of [0, 1, 2]) await expect(rows.nth(index).getByText('YouTube との接続が切れています', { exact: false })).toBeVisible({ timeout: 45_000 })
    const videos = await withDatabase((prisma) => prisma.youTubeVideo.findMany({ where: { id: { in: mine } }, select: { photoUrls: true } }))
    // YouTube のコマで済ませていれば、3枚になる
    expect(videos.map(({ photoUrls }) => photoUrls.length)).toEqual([6, 6, 6])
  })

  test('動画を移している途中で読み込み直しても、続きから送る', async ({ page }) => {
    test.setTimeout(60_000)
    await loginAsSiteAdmin(page)
    const title = uniqueTitle('途中で読み込み直す動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    await attachOldVideo(title, fileURLToPath(new URL('./fixtures/iphone-spatial.mov', import.meta.url)))
    await connect(page)

    // 受け口を作ったあとの、動画を送る依頼で止める
    const isMove = (request: Request) => request.url().endsWith('/api/youtube/uploads') && request.postDataJSON()?.action === 'move'
    let stuck = true
    await page.route('**/api/youtube/uploads', (route) => (stuck && route.request().postDataJSON()?.uploadUrl ? new Promise<void>(() => {}) : route.continue()))
    const move = page.getByRole('button', { name: `${title} 動画 1 を移す` })
    const [held] = await Promise.all([page.waitForRequest((request) => isMove(request) && request.postDataJSON().uploadUrl !== null), move.click()])
    await page.reload()
    stuck = false

    const [resumed] = await Promise.all([page.waitForRequest(isMove), move.click()])
    expect(resumed.postDataJSON().uploadUrl).toBe(held.postDataJSON().uploadUrl)
    await expect(page.getByRole('listitem').filter({ hasText: `${title} の動画 1` }).getByText('移しました')).toBeVisible({ timeout: 30_000 })
    expect((await remoteVideos(page)).filter((video) => video.snippet.title === title)).toHaveLength(1)
    const kept = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('bold-video-move:')).length)
    expect(await kept()).toBe(0)

    // 移している途中でログアウトしたら、同じ端末を使うほかの人に残さない。
    // 「動画の管理」を開くたびに、いま残っている動画に無いものは消えるので、ほかのページで入れる
    // メニューから移る。移し終えたあとの読み直しの途中で goto すると、Safari の仕組みでは「動画の管理」へ引き戻される
    await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'マイページ' }).click()
    await page.waitForURL('/profile')
    await page.evaluate(() => localStorage.setItem('bold-video-move:https://example.com/a.mp4', '{}'))
    await logOut(page)
    expect(await kept()).toBe(0)
  })

  test('つなげるのはサイト管理者だけ。メンバーは動画を上げられない', async ({ page, browser }) => {
    await loginAsAdminRole(page)
    await page.goto('/posts/videos')
    await expect(page.getByText('つなげるのはサイト管理者です')).toBeVisible()
    await expect(page.getByRole('button', { name: /YouTube とつな/ })).toHaveCount(0)
    // 合い言葉の無い戻りは、だれがやっても受け付けない
    await page.goto('/api/youtube/callback?code=x&state=y')
    await expect(page.getByText('時間が経ちすぎました')).toBeVisible()

    const context = await browser.newContext()
    const member = await context.newPage()
    await loginAsMember(member)
    const response = await member.request.post('/api/youtube/uploads', { data: { action: 'start', name: 'a.mp4', size: 10, type: 'video/mp4' } })
    expect(response.status()).toBe(403)
    await context.close()
  })
})
