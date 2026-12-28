import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page, type Request } from '@playwright/test'
import { withDatabase } from './database'
import { logOut, loginAsAdminRole, loginAsMember, loginAsSiteAdmin, pressAndAgree, uniqueTitle } from './helpers'
import { attachOldVideo } from './old-video'
import { resetYouTube } from './youtube-state'

// YouTube と Google の認証は、代役（node scripts/dev-storage.js）を使う。
// つなぐと、動画の送り先がサイト全体で変わるので、ほかのテストが終わってから1つずつ流す（playwright.config.ts）
test.describe.configure({ mode: 'serial' })

const YOUTUBE = 'http://localhost:3901/youtube'

type RemoteVideo = { id: string; snippet: { title: string; description: string }; status: { privacyStatus: string; selfDeclaredMadeForKids: boolean } }

const remoteVideos = async (page: Page): Promise<RemoteVideo[]> => (await page.request.get(`${YOUTUBE}/dev/videos`)).json()

/** 中身は見られないので、ただのデータでよい。cut-once を含む名前は、代役が1回目の送信を途中で切る */
const videoFile = (name: string) => ({ name, mimeType: 'video/mp4', buffer: Buffer.alloc(3 * 1024 * 1024, 7) })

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

async function sendVideo(page: Page, name: string): Promise<void> {
  await page.getByLabel(/^動画を選ぶ（YouTube/).setInputFiles(videoFile(name))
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
    await page.getByRole('button', { name: '公開する' }).click()
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()
    await expect(page.getByRole('button', { name: 'YouTube の動画 1を再生する' })).toBeVisible()

    // 限定公開で上がり、題名が報告の題名になる
    const mine = async (name: string) => (await remoteVideos(page)).find((video) => video.snippet.title === name)
    await expect.poll(() => mine(title), { timeout: 15_000 }).toMatchObject({ status: { privacyStatus: 'unlisted', selfDeclaredMadeForKids: false }, snippet: { description: `活動報告: ${postUrl}` } })
    const { id } = (await mine(title))!

    // 動画の管理から、報告へ行ける。報告に付いている動画は、ここからは消せない
    await page.goto('/posts/videos')
    const row = page.getByRole('listitem').filter({ hasText: title })
    await expect(row.getByText('1:05')).toBeVisible()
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

  test('15分を超える動画は、チャンネルの電話番号の確認が済んでいなければ、送る前に止める', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await setLongUploads(page, 'eligible')
    try {
      await connect(page)
      await expect(page.getByText('15分を超える動画は、チャンネルの電話番号の確認が済むまで上げられません')).toBeVisible()
      await expect(page.getByRole('link', { name: 'YouTube の確認の画面' })).toHaveAttribute('href', 'https://www.youtube.com/verify')
      const before = (await remoteVideos(page)).length

      await page.goto('/posts/new')
      const picker = page.getByLabel(/^動画を選ぶ（YouTube/)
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

    await page.request.post(`${YOUTUBE}/dev/revoke`)
    await page.goto('/posts/new')
    await page.getByLabel(/^動画を選ぶ（YouTube/).setInputFiles(videoFile('b.mp4'))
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
    await expect(page.getByLabel('動画を選ぶ（長い動画も可）')).toBeVisible()
  })

  test('サイトに保存した動画を移すと、報告の動画が入れ替わる。元の動画は、確かめてから消す', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsSiteAdmin(page)
    const title = uniqueTitle('移す動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByRole('button', { name: '公開する' }).click()
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()
    const originalUrl = await attachOldVideo(title, fileURLToPath(new URL('./fixtures/iphone-spatial.mov', import.meta.url)))
    await connect(page)

    const row = page.getByRole('listitem').filter({ hasText: `${title} の動画 1` })
    await row.getByRole('button', { name: `${title} 動画 1 を移す` }).click()
    await expect(row.getByText('移しました')).toBeVisible({ timeout: 30_000 })
    expect((await remoteVideos(page)).find((video) => video.snippet.title === title)).toMatchObject({ status: { privacyStatus: 'unlisted' }, snippet: { description: `活動報告: ${postUrl}` } })

    // YouTube の処理が終わったことを画面が確かめ、報告を入れ替える。元の動画はまだ残っている
    const removeOriginals = page.getByRole('button', { name: '元の動画を消す（1本）' })
    await expect(removeOriginals).toBeVisible({ timeout: 30_000 })
    expect((await page.request.get(originalUrl)).status()).toBe(200)
    await pressAndAgree(removeOriginals)
    await expect.poll(async () => (await page.request.get(originalUrl)).status(), { timeout: 15_000 }).toBe(404)
    await expect(page.getByText('元の動画がサイトに残っています')).toHaveCount(0)

    await page.goto(postUrl)
    await expect(page.getByRole('button', { name: 'YouTube の動画 1を再生する' })).toBeVisible()
    await expect(page.getByRole('button', { name: '動画 1を再生する', exact: true })).toHaveCount(0)
  })

  test('動画を移している途中で読み込み直しても、続きから送る', async ({ page }) => {
    test.setTimeout(60_000)
    await loginAsSiteAdmin(page)
    const title = uniqueTitle('途中で読み込み直す動画')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByRole('button', { name: '公開する' }).click()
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
    await page.goto('/profile')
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
