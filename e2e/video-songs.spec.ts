// 活動報告の動画に付けた曲と、演奏のページ。YouTube の埋め込みは、同じ知らせをやり取りする代役のページにする。
import { expect, type Page } from '@playwright/test'
import { withDatabase } from './database'
import { loginAsAdminRole, loginAsNewMember, uniqueTitle } from './helpers'
import { test } from './test'

const VIDEO_ID = 'aqz-KE-bpKQ'

/** YouTube の埋め込みの代役。`start` から数え始め、「聞いている」と言われたら位置を知らせる */
const PLAYER = `<!doctype html><title>player</title><script>
  let time = Number(new URLSearchParams(location.search).get('start'))
  const send = (event, info) => parent.postMessage(JSON.stringify({ event, info }), '*')
  addEventListener('message', ({ data }) => {
    const message = JSON.parse(data)
    if (message.event === 'listening') { send('initialDelivery', { currentTime: time }); send('onReady', null); setInterval(() => send('infoDelivery', { currentTime: time }), 50) }
    if (message.func === 'seekTo') time = message.args[0]
    document.title = String(time)
  })
  window.play = (seconds) => { time = seconds }
  window.position = () => time
</script>`

type PlayerWindow = { play: (seconds: number) => void; position: () => number }

async function fakeYouTube(page: Page): Promise<void> {
  await page.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ contentType: 'text/html', body: PLAYER }))
}
const player = (page: Page) => page.frames().find((frame) => frame.url().includes(`/embed/${VIDEO_ID}`))
const playedTo = (page: Page, seconds: number) => player(page)!.evaluate((to) => (window as unknown as PlayerWindow).play(to), seconds)
const position = (page: Page) => player(page)?.evaluate(() => (window as unknown as PlayerWindow).position())

/** 課題曲2つのライブと、動画の付いた公開済みの報告。member が1曲目を担当している */
async function seedReport(member: string, videos: { youtubeUrls?: string[]; videoUrls?: string[] }) {
  const [first, second] = [uniqueTitle('一曲目'), uniqueTitle('二曲目')]
  const parts = (player: string) => [{ instrument: 'bass', player }]
  const songs = JSON.stringify([{ title: first, sheetUrl: '', youtubeUrl: '', parts: parts(member) }, { title: second, sheetUrl: '', youtubeUrl: '', parts: parts('ほかの人') }])
  const { id } = await withDatabase(async (prisma) => {
    const event = await prisma.event.create({ data: { title: uniqueTitle('曲の付くライブ'), content: '', date: new Date('2025-05-01T18:00:00Z'), songs }, select: { id: true } })
    const user = await prisma.user.findFirstOrThrow({ where: { role: 'admin' }, select: { id: true } })
    return prisma.post.create({ data: { title: uniqueTitle('曲の付く報告'), content: '', status: 'published', userId: user.id, eventId: event.id, ...videos }, select: { id: true } })
  })
  return { url: `/posts/${id}`, first, second }
}

test('再生しながら曲名を押すと、その位置で曲が付く。ログインしていない人も、曲を押すとそこから再生できる', async ({ page, browser }) => {
  const visitor = await (await browser.newContext()).newPage()
  const memberPage = await (await browser.newContext()).newPage()
  const { name } = await loginAsNewMember(memberPage)
  const { url, first, second } = await seedReport(name, { youtubeUrls: [`https://youtu.be/${VIDEO_ID}`] })
  await fakeYouTube(page)
  await loginAsAdminRole(page)
  await page.goto(url)
  await page.getByRole('button', { name: '動画に曲を付ける' }).click()
  const editor = page.getByRole('group', { name: 'YouTube の動画 1 の曲' })
  const songButton = (title: string) => editor.getByRole('button', { name: title, exact: true })
  await page.getByRole('button', { name: 'YouTube の動画 1を再生する' }).click()
  await expect.poll(() => position(page)).toBe(0)
  await playedTo(page, 83.7)
  // 再生位置は、少し遅れて届く。届くまでは押し直して外す
  await expect(async () => {
    await songButton(first).click()
    const start = editor.getByLabel(`「${first}」の始まり`)
    if ((await start.inputValue()) !== '1:23') await editor.getByRole('button', { name: `「${first}」を外す` }).click()
    await expect(start).toHaveValue('1:23', { timeout: 100 })
  }).toPass()
  await expect(page.getByRole('status').filter({ hasText: `「${first}」を 1:23 に付けました` })).toBeInViewport()
  // 同じ位置に、別の曲は付かない
  await songButton(second).click()
  await expect(page.getByRole('alert').filter({ hasText: `1:23 には「${first}」が付いています` })).toBeVisible()
  await playedTo(page, 300)
  await expect(async () => {
    await songButton(second).click()
    await expect(editor.getByLabel(`「${second}」の始まり`)).toHaveValue('5:00', { timeout: 100 })
  }).toPass()
  // 数字でも直せる。読めない書き方は保存されない
  const start = editor.getByLabel(`「${second}」の始まり`)
  await start.fill('4分')
  await page.getByRole('button', { name: '曲を保存' }).click()
  await expect(page.getByRole('alert').filter({ hasText: `「${second}」の始まりは、4:30 のように入力してください` })).toBeVisible()
  await start.fill('4:30')
  await page.getByRole('button', { name: '曲を保存' }).click()
  await expect(page.getByRole('button', { name: `▶ 4:30 ${second}` })).toBeVisible()
  await expect(page.getByRole('button', { name: '曲を保存' })).toHaveCount(0)

  await fakeYouTube(visitor)
  await visitor.goto(url)
  await expect(visitor.getByRole('button', { name: '動画に曲を付ける' })).toHaveCount(0)
  await visitor.getByRole('button', { name: `▶ 4:30 ${second}` }).click()
  await expect.poll(() => position(visitor)).toBe(270)
  // 再生が始まったあとは、同じ動画の中で移る
  await visitor.getByRole('button', { name: `▶ 1:23 ${first}` }).click()
  await expect.poll(() => position(visitor)).toBe(83)

  // 担当した曲だけが、自分の演奏に出る
  await fakeYouTube(memberPage)
  await memberPage.goto('/profile')
  await memberPage.getByRole('link', { name: /^自分の演奏/ }).click()
  await expect(memberPage.getByRole('heading', { level: 1, name: '自分の演奏' })).toBeVisible()
  await expect(memberPage.getByRole('listitem').filter({ hasText: first }).getByRole('img', { name: 'ベース' })).toBeVisible()
  await expect(memberPage.getByRole('main')).not.toContainText(second)
  await memberPage.getByRole('button', { name: /を再生する$/ }).click()
  await expect.poll(() => position(memberPage)).toBe(83)
  const songsUrl = memberPage.url()
  // ほかのメンバーの演奏も見られる
  await page.goto(songsUrl)
  await expect(page.getByRole('heading', { level: 1, name: `${name} さんの演奏` })).toBeVisible()
  await expect(page.getByRole('button', { name: `▶ 1:23 ${first}` })).toBeVisible()
  await visitor.context().close()
  await memberPage.context().close()
})

test('サイトに保存した動画でも、曲を押すとそこから再生する。直すのをやめると、もとに戻る', async ({ page, baseURL, browserName }) => {
  // 自動テストの Firefox は、mp4 を再生できない
  const videoUrl = `${baseURL}/guide-clips/songs.${browserName === 'firefox' ? 'webm' : 'mp4'}`
  const { url, first } = await seedReport('だれか', { videoUrls: [videoUrl] })
  await loginAsAdminRole(page)
  await page.goto(url)
  await page.getByRole('button', { name: '動画に曲を付ける' }).click()
  const editor = page.getByRole('group', { name: '動画 1 の曲' })
  await editor.getByRole('button', { name: first, exact: true }).click()
  await editor.getByLabel(`「${first}」の始まり`).fill('0:09')
  await page.getByRole('button', { name: '曲を保存' }).click()
  const song = page.getByRole('button', { name: `▶ 0:09 ${first}` })
  await song.click()
  const video = page.locator('.post-video video')
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThanOrEqual(9)

  await page.getByRole('button', { name: '動画の曲を直す' }).click()
  await editor.getByRole('button', { name: `「${first}」を外す` }).click()
  await page.getByRole('button', { name: 'やめる' }).click()
  await expect(song).toBeVisible()
  await page.getByRole('button', { name: '動画の曲を直す' }).click()
  await editor.getByRole('button', { name: `「${first}」を外す` }).click()
  await page.getByRole('button', { name: '曲を保存' }).click()
  await expect(page.getByRole('button', { name: '動画に曲を付ける' })).toBeVisible()
  await expect(song).toHaveCount(0)
})

test('直している間に、ほかの人が付けた曲を消さない。直した欄の古い注意は残らない', async ({ page }) => {
  const { url, first, second } = await seedReport('だれか', { youtubeUrls: [`https://youtu.be/${VIDEO_ID}`] })
  const postId = url.split('/').at(-1)!
  await loginAsAdminRole(page)
  await page.goto(url)
  await page.getByRole('button', { name: '動画に曲を付ける' }).click()
  const editor = page.getByRole('group', { name: 'YouTube の動画 1 の曲' })
  await editor.getByRole('button', { name: first, exact: true }).click()
  await editor.getByRole('button', { name: second, exact: true }).click()
  const warning = page.getByRole('alert').filter({ hasText: `0:00 には「${first}」が付いています` })
  await expect(warning).toBeVisible()
  await editor.getByLabel(`「${first}」の始まり`).fill('0:30')
  await expect(warning).toHaveCount(0)
  // ほかの人が曲を付けたあと、いいねで画面が新しくなる
  await withDatabase((prisma) => prisma.postSong.create({ data: { postId, title: second, videoUrl: `https://youtu.be/${VIDEO_ID}`, startSeconds: 60 } }))
  await page.getByRole('button', { name: /^いいね！/ }).click()
  await expect(page.getByRole('button', { name: /^いいね済み/ })).toHaveAttribute('aria-disabled', 'false')
  await page.getByRole('button', { name: '曲を保存' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'この報告の曲が更新されました' })).toBeInViewport()
  // やめると、ほかの人の曲が見える。開き直しても、前のエラーは残らない
  await page.getByRole('button', { name: 'やめる' }).click()
  await expect(page.getByRole('button', { name: `▶ 1:00 ${second}` })).toBeVisible()
  await page.getByRole('button', { name: '動画の曲を直す' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '更新されました' })).toHaveCount(0)
})

test('ライブの課題曲の題名を変えると、動画に付いた曲も直すかを選べる', async ({ page }) => {
  const { url, first, second } = await seedReport('だれか', { youtubeUrls: [`https://youtu.be/${VIDEO_ID}`] })
  const postId = url.split('/').at(-1)!
  const eventId = await withDatabase(async (prisma) => {
    const { eventId } = await prisma.post.findUniqueOrThrow({ where: { id: postId }, select: { eventId: true } })
    await prisma.postSong.createMany({ data: [first, second].map((title, i) => ({ postId, eventId, title, videoUrl: `https://youtu.be/${VIDEO_ID}`, startSeconds: i * 60 })) })
    return eventId
  })
  await loginAsAdminRole(page)
  await page.goto(`/events/${eventId}/edit`)
  const titles = page.getByLabel('曲名', { exact: true })
  const alsoVideos = (title: string) => page.getByRole('checkbox', { name: `動画に付いた「${title}」の曲名も直す` })
  await expect(alsoVideos(first)).toHaveCount(0)
  await titles.nth(0).fill(`${first} 直し`)
  await titles.nth(1).fill(`${second} 別の曲`)
  await expect(alsoVideos(first)).toBeChecked()
  await alsoVideos(second).uncheck()
  await page.getByRole('button', { name: '更新する' }).click()
  await page.waitForURL(`/events/${eventId}`)
  await page.goto(url)
  await expect(page.getByRole('button', { name: `▶ 0:00 ${first} 直し`, exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: `▶ 1:00 ${second}`, exact: true })).toBeVisible()
})
