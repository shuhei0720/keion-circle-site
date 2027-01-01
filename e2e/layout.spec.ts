import { expect, type Page } from '@playwright/test'
import sharp from 'sharp'
import { withDatabase } from './database'
import { expectBelowMenu, holdScripts, loginAsAdminRole, loginAsMember, loginAsNewMember, loginAsSiteAdmin, uniqueTitle, waitReady } from './helpers'
import { test } from './test'
import { E2E_PREFIX, E2E_USERS } from './users'

/** 画面が横にはみ出していないか（スマホで、左右に動かさないと読めない状態になっていないか） */
async function expectNoSideScroll(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, `${label} が横に ${overflow}px はみ出している`).toBeLessThanOrEqual(0)
}

test.describe('スマホの幅での表示', () => {
  test.use({ viewport: { width: 375, height: 700 } })

  test('どの画面も、横にはみ出さない', async ({ page }) => {
    // いちばん多くの操作が出る、サイト管理者で確かめる
    await loginAsSiteAdmin(page)
    const paths = ['/', '/activity-schedules', '/events', '/schedule', '/polls', '/polls/new', '/songs', '/songs/new', '/posts', '/posts/new', '/posts/drafts', '/activity-schedules/new', '/events/new', '/users', '/users/manage', '/backup', '/profile', '/start', '/assistant', '/guide', '/terms', '/privacy']
    for (const path of paths) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }

    // 個別のページ（表や写真が入る）も確かめる
    for (const list of ['/polls', '/activity-schedules', '/events', '/posts']) {
      await page.goto(list)
      const first = page.locator('main a[href^="/polls/c"], main a[href^="/activity-schedules/c"], main a[href^="/events/c"], main a[href^="/posts/c"]').first()
      // 見本は準備（global-setup.ts）が1件ずつ作る。リンクが無いまま、空振りで通さない
      await expect(first, `${list} に、個別ページへのリンクが無い`).toBeVisible()
      const href = await first.getAttribute('href')
      await page.goto(href!)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, href!)
    }
  })

  test('ログインせずに開く日程調整のページは、候補が50個、人が15人でも、横にはみ出さない', async ({ page }) => {
    const shareKey = await withDatabase(async (prisma) => {
      const title = `${E2E_PREFIX}${'長い題名'.repeat(20)}`
      const guests = Array.from({ length: 15 }, (_, i) => ({ name: `${i}${'name'.repeat(7)}`, comment: 'https://example.com/'.repeat(10) }))
      const options = Array.from({ length: 50 }, (_, i) => ({ startsAt: new Date(Date.UTC(2037, 0, 1 + i, 19)) }))
      const poll = await prisma.poll.create({ data: { title, kind: 'activity', location: 'a'.repeat(100), options: { create: options }, guests: { create: guests } }, select: { shareKey: true } })
      return poll.shareKey
    })
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 700 })
      await page.goto(`/answer/${shareKey}`)
      // 候補の50行と、コメントの行
      await expect(page.locator('.board-table tbody tr')).toHaveCount(51)
      await expectNoSideScroll(page, `/answer（幅 ${width}）`)
    }
  })

  test('題名・場所・名前が切れ目の無い長い文字でも、横にはみ出さない', async ({ page }) => {
    const long = `${E2E_PREFIX}${'https://www.youtube.com/watch?v=aqz-KE-bpKQ'.repeat(3)}`.slice(0, 100)
    // 予定の日時は「日本時刻の数字を UTC として保存」する。今日のいちばん遅い時刻なら、ホーム・一覧・カレンダーのどれにも出る
    const date = new Date(`${new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)}T23:59:00Z`)
    const paths = await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.siteAdmin.email }, select: { id: true } })
      const songs = JSON.stringify([{ title: long, sheetUrl: `https://example.com/${long}`, youtubeUrl: '', parts: [{ instrument: 'vocal', player: long.slice(0, 40) }] }])
      const event = await prisma.event.create({ data: { title: long, date, locationName: long, content: long, songs, userId, tasks: { create: [{ title: long }, { title: `${E2E_PREFIX}${'a'.repeat(90)}`, userId }] } } })
      const post = await prisma.post.create({ data: { title: long, content: long, youtubeUrls: [], videoUrls: [], images: [], status: 'published', userId } })
      const poll = await prisma.poll.create({ data: { title: long, kind: 'activity', location: long, description: long, userId, options: { create: [{ startsAt: date }] }, guests: { create: [{ name: long.slice(0, 30), comment: long }] } } })
      await prisma.comment.create({ data: { content: long, userId, postId: post.id } })
      const song = { title: long, artist: long, youtubeUrl: 'https://example.com/a', lyricsUrl: 'https://example.com/b', seconds: 245, note: long.slice(0, 200), userId }
      const songPoll = await prisma.songPoll.create({
        data: { title: long, description: long, eventId: event.id, userId, candidates: { create: [{ ...song, votes: { create: { value: 'best', userId } }, parts: { create: { instrument: 'backing_guitar', player: long.slice(0, 40), userId } } }] } },
        select: { id: true, candidates: { select: { id: true } } },
      })
      const songPath = `/songs/${songPoll.id}`
      const fee = await prisma.feeSheet.create({
        data: { title: long, direction: 'collect', note: long, deadline: date, userId, entries: { create: [{ name: long.slice(0, 40), amount: 1_000_000, userId }, { name: long.slice(1, 41), amount: 1_000_000, settledAt: new Date(), settledById: userId }] } },
      })
      return [`/fees/${fee.id}`, `/fees/${fee.id}/edit`, `/events/${event.id}`, `/events/${event.id}/edit`, `/posts/${post.id}`, `/polls/${poll.id}`, `/polls/${poll.id}/decide`, `/polls/${poll.id}?edit=new`, songPath, `${songPath}/edit`, `${songPath}/decide`, `${songPath}/candidates/${songPoll.candidates[0].id}`]
    })
    await loginAsSiteAdmin(page)
    for (const path of [...paths, '/', '/events', '/schedule', '/polls', '/songs', '/fees', '/posts', `/posts?q=${encodeURIComponent(long.slice(0, 20))}`]) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }
    // PC では、右側に並ぶ一覧にも題名が出る
    await page.setViewportSize({ width: 1280, height: 800 })
    for (const path of [...paths, '/']) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }
    // 押すと開くフォームにも、準備の名前と人の名前が出る
    const event = paths.find((path) => /^\/events\/[^/]+$/.test(path))!
    for (const width of [700, 320]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(event)
      await page.getByText('担当を決める', { exact: true }).click()
      await expect(page.getByRole('button', { name: '担当を保存する' })).toBeVisible()
      await expectNoSideScroll(page, `${event}（幅 ${width}）`)
      // 表の角を丸くするために、はみ出した文字は切れる。切れずに、折り返して全部読めること
      const cut = await page.locator('#tasks th').evaluateAll((cells) => cells.filter((cell) => cell.scrollWidth > cell.clientWidth).length)
      expect(cut, `名前が切れている準備の数（幅 ${width}）`).toBe(0)
    }
  })

  test('いちばん幅の狭いスマホでも、よく見る画面は横にはみ出さない', async ({ page }) => {
    // 月・日・時刻がどれも2けたで、いちばん長くなる日時
    const poll = await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.siteAdmin.email }, select: { id: true } })
      const title = `${E2E_PREFIX}幅の狭いスマホ`
      return prisma.poll.create({ data: { title, kind: 'activity', userId, options: { create: [{ startsAt: new Date('2029-12-23T20:30:00Z') }, { startsAt: new Date('2029-12-30T20:30:00Z') }] } } })
    })
    await page.setViewportSize({ width: 320, height: 640 })
    await loginAsSiteAdmin(page)
    for (const path of ['/', '/activity-schedules', '/events', '/schedule', '/posts', '/polls', `/polls/${poll.id}`, '/songs', '/fees', '/fees/new']) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }
  })

  test('出欠のボタンは、どの幅のスマホでも、予定の枠からはみ出さない', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.goto('/')
    const buttons = page.getByRole('main').getByRole('group', { name: /の出欠$/ })
    await expect(buttons.first()).toBeVisible()
    for (const width of [390, 375, 360, 320]) {
      await page.setViewportSize({ width, height: 700 })
      const over = await buttons.evaluateAll((groups) => Math.max(...groups.map((group) => group.getBoundingClientRect().right - group.closest('.schedule-info')!.getBoundingClientRect().right)))
      expect(over, `幅 ${width}px で ${over}px はみ出している`).toBeLessThanOrEqual(0)
    }
  })

  test('題名の帯の音の波は、ログインしている人にだけ出る', async ({ page }) => {
    await page.goto('/auth/signin')
    await expect(page.locator('.site-header')).toBeVisible()
    await expect(page.locator('.header-wave')).toHaveCount(0)
    await loginAsSiteAdmin(page)
    await expect(page.locator('.header-wave')).toBeVisible()
  })

  test('題名の帯は、どの幅でも、題名・サブタイトル・音の波が重ならず、画面に収まる', async ({ page }) => {
    // 動いている途中だと、測るたびに棒の高さが変わる
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await loginAsSiteAdmin(page)
    for (const width of [320, 390, 480, 481, 760, 761, 1024, 1280, 1920, 3440]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      await expect(page.locator('.header-wave')).toBeVisible()
      await expectNoSideScroll(page, `${width}px`)
      const { head, title, desc, bars, below } = await page.locator('.site-header').evaluate((header) => {
        const box = (element: Element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const { left, right, top, bottom } = range.getBoundingClientRect()
          return { left, right, top, bottom }
        }
        return {
          head: header.getBoundingClientRect().toJSON() as DOMRect,
          title: box(header.querySelector('.site-title')!),
          desc: box(header.querySelector('.site-desc')!),
          below: header.querySelector('.site-desc')!.getBoundingClientRect().top - header.querySelector('.site-title')!.getBoundingClientRect().bottom,
          // 入らない棒は、次の行へ送られて隠れている
          bars: [...header.querySelectorAll('.header-wave i')].map((bar) => bar.getBoundingClientRect().toJSON() as DOMRect).filter((bar) => bar.top < header.getBoundingClientRect().bottom),
        }
      })
      const wave = { left: Math.min(...bars.map((bar) => bar.left)), right: Math.max(...bars.map((bar) => bar.right)), top: Math.min(...bars.map((bar) => bar.top)), bottom: Math.max(...bars.map((bar) => bar.bottom)) }
      const box = (await page.locator('.header-wave').boundingBox())!
      for (const bar of bars) expect(Math.abs((bar.top + bar.bottom) / 2 - (box.y + box.height / 2)), `幅 ${width}px で、棒の中心が波の真ん中からずれる`).toBeLessThan(1)
      expect(bars.length, `幅 ${width}px の棒の本数`).toBeGreaterThanOrEqual(15)
      expect(wave.left - Math.max(title.right, desc.right), `幅 ${width}px で、文字と波の間`).toBeGreaterThanOrEqual(8)
      expect(below, `幅 ${width}px で、題名とサブタイトルが重なる`).toBeGreaterThanOrEqual(-0.5)
      for (const [name, part] of Object.entries({ title, desc, wave })) {
        expect(part.left, `幅 ${width}px の ${name} の左`).toBeGreaterThanOrEqual(0)
        expect(part.right, `幅 ${width}px の ${name} の右`).toBeLessThanOrEqual(width)
        expect(part.top, `幅 ${width}px の ${name} の上`).toBeGreaterThanOrEqual(head.top)
        expect(part.bottom, `幅 ${width}px の ${name} の下`).toBeLessThanOrEqual(head.bottom)
      }
    }
  })

  test('窓の幅を変えても、メニューの印は、いまいる場所の下に付いてくる', async ({ page, isMobile }) => {
    test.skip(isMobile, 'メニューが1列に並ぶ幅で試す')
    await loginAsSiteAdmin(page)
    const gap = () => page.locator('.site-nav').evaluate((nav) => Math.abs(nav.querySelector('.nav-mark')!.getBoundingClientRect().left - nav.querySelector('[data-marked]')!.getBoundingClientRect().left - 10))
    for (const width of [1280, 1920, 1100]) {
      await page.setViewportSize({ width, height: 800 })
      await expect.poll(gap, { message: `幅 ${width}px` }).toBeLessThan(1)
    }
  })

  test('ブラウザの設定で文字だけを大きくしても、メニューの印は、いまいる場所の下に付いてくる', async ({ page, isMobile }) => {
    test.skip(isMobile, 'スマホの幅では、項目の幅が文字の大きさで変わらない')
    await loginAsSiteAdmin(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/posts')
    const gap = () =>
      page.locator('.site-nav').evaluate((nav) => {
        const [mark, link] = ['.nav-mark', '[data-marked]'].map((part) => nav.querySelector(part)!.getBoundingClientRect())
        return Math.max(Math.abs(mark.left - link.left - 10), Math.abs(mark.right - link.right + 10))
      })
    await expect.poll(gap).toBeLessThan(1)
    // ブラウザの設定は試しから変えられないので、同じことを項目の文字で起こす
    for (const size of ['18px', '15px']) {
      await page.locator('.site-nav').evaluate((nav, fontSize) => nav.querySelectorAll('a').forEach((link) => (link.style.fontSize = fontSize)), size)
      await expect.poll(gap, { message: `文字 ${size}` }).toBeLessThan(1)
    }
  })

  test('スマホで文字を大きくしても、メニューは折り返して、右端が画面の外に出ない', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/')
    const nav = page.locator('.site-nav')
    const rightEdge = () => nav.evaluate((el) => Math.max(...[...el.querySelectorAll('a')].map((link) => link.getBoundingClientRect().right)) - window.innerWidth)
    const rowHeight = () => nav.evaluate((el) => Math.round(el.querySelector('a')!.getBoundingClientRect().height))
    // ふだんの大きさでは、1行のまま
    expect(await rowHeight()).toBe(44)
    // 端末の設定は試しから変えられないので、同じことを項目の文字で起こす（150% と 200%）
    for (const scale of [1.5, 2]) {
      await nav.evaluate((el, times) => {
        for (const link of el.querySelectorAll('a')) {
          link.style.fontSize = ''
          link.style.fontSize = `${parseFloat(getComputedStyle(link).fontSize) * times}px`
        }
      }, scale)
      expect(await rightEdge(), `文字 ${scale * 100}%`).toBeLessThanOrEqual(0)
      await expectNoSideScroll(page, `文字 ${scale * 100}% のメニュー`)
    }
    expect(await rowHeight()).toBeGreaterThan(44)
  })

  test('右上の名前は、全部入る幅のときだけ出る（途中で切らない）', async ({ page, isMobile }) => {
    test.skip(isMobile, 'メニューが1列に並ぶ幅で試す')
    await loginAsSiteAdmin(page)
    const who = page.locator('.site-nav .who')
    /** 名前の文字が、1行ぶんの枠の中に、端から端まで見えているか */
    const shown = () =>
      who.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const [box, text] = [el.getBoundingClientRect(), range.getBoundingClientRect()]
        return text.top < box.bottom - 1 && text.left >= box.left - 1 && text.right <= box.right + 1
      })
    for (const [width, whole] of [[1280, true], [768, false]] as const) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      expect(await shown(), `幅 ${width}px`).toBe(whole)
      // メニューの高さは変わらない
      expect(await page.locator('.site-nav').evaluate((el) => Math.round(el.getBoundingClientRect().height))).toBe(48)
      await expectNoSideScroll(page, `幅 ${width}px`)
    }
  })

  test('カレンダーの « » は、字より広い範囲で押せる', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.goto('/')
    for (const name of ['前の月', '次の月']) {
      const box = (await page.locator('.calendar caption').getByRole('link', { name }).boundingBox())!
      expect(box.width, name).toBeGreaterThanOrEqual(40)
      expect(box.height, name).toBeGreaterThanOrEqual(40)
    }
    // 広げた範囲の端を押しても、月が替わる
    await page.locator('.calendar caption').getByRole('link', { name: '次の月' }).click({ position: { x: 38, y: 44 } })
    await expect(page).toHaveURL(/\/schedule\?month=\d{4}-\d{2}$/)
  })

  test('ログイン前のトップだけ、写真と題名の大きな帯が出る', async ({ page }) => {
    await page.goto('/')
    const photos = page.locator('.top-photos span')
    // 5枚とも別の写真で、スマホでも全部出て、開ける
    await expect(photos).toHaveCount(5)
    const urls = await photos.evaluateAll((all) => all.map((element) => /url\("(.+)"\)/.exec(getComputedStyle(element).backgroundImage)?.[1]))
    expect(new Set(urls).size).toBe(5)
    for (let i = 0; i < 5; i++) {
      await expect(photos.nth(i)).toBeInViewport()
      expect(urls[i]).toContain('/avatars/top/')
      expect((await page.request.get(urls[i]!)).headers()['content-type']).toContain('image/')
    }
    await expect(page.locator('.site-header')).toHaveCount(0)

    // ほかのページへ移ると、いつもの帯に替わる。戻ると、また出る
    const top = page.locator('.top-header')
    await top.getByRole('link', { name: 'ログイン' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'ログイン' })).toBeVisible()
    await expect(page.locator('.site-header')).toBeVisible()
    await expect(top).toHaveCount(0)
    await page.locator('.site-title').getByRole('link').click()
    await top.getByRole('link', { name: '新規登録' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '新規登録' })).toBeVisible()

    await loginAsSiteAdmin(page)
    await page.goto('/')
    await expect(page.locator('.site-header')).toBeVisible()
    await expect(top).toHaveCount(0)
  })

  test('ログイン前のトップの写真が読めないときは、帯の色だけになり、題名とボタンは使える', async ({ page }) => {
    await page.route('**/avatars/top/**', (route) => route.abort())
    await page.goto('/', { waitUntil: 'load' })
    await expect(page.getByRole('heading', { level: 1, name: 'BOLD 軽音' })).toBeVisible()
    await expect(page.locator('.top-photos span')).toHaveCount(5)
    // 写真の所に、壊れた画像の印や枠が出ていない（どこも同じ色）。
    // 試しに使う iPhone のブラウザは、どのページでも左上のすみの 1px を少し暗く写すので、すみは見ない
    const { channels } = await sharp(await page.screenshot({ clip: { x: 10, y: 10, width: 300, height: 140 }, animations: 'disabled' })).stats()
    expect(channels.map(({ min, max }) => max - min)).toEqual(channels.map(() => 0))

    await page.locator('.top-header').getByRole('link', { name: 'ログイン' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'ログイン' })).toBeVisible()
  })

  test('ログイン前のトップは、どの幅でも、題名とボタンが画面に収まり、写真が5枚とも同じ幅で見える', async ({ page }) => {
    for (const [width, height] of [[320, 568], [390, 844], [667, 375], [760, 1000], [761, 1000], [1024, 768], [1280, 800], [1920, 1080], [3440, 1440]]) {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await expectNoSideScroll(page, `${width}px`)
      const top = page.locator('.top-header')
      for (const part of [top.getByRole('heading', { level: 1 }), top.getByRole('link', { name: 'ログイン' }), top.getByRole('link', { name: '新規登録' })]) {
        const { left, right, bottom, inner } = await part.evaluate((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const { left, right, bottom } = range.getBoundingClientRect()
          return { left, right, bottom, inner: element.scrollWidth <= element.clientWidth }
        })
        expect(left, `幅 ${width}px の左`).toBeGreaterThanOrEqual(0)
        expect(right, `幅 ${width}px の右`).toBeLessThanOrEqual(width)
        expect(bottom, `幅 ${width}px の下`).toBeLessThanOrEqual(height)
        expect(inner, `幅 ${width}px で文字が枠からはみ出す`).toBe(true)
      }
      // 写真は5枚とも、同じくらいの幅で見える（斜めに切った分は、高さの真ん中で測る）
      const visible = await page.locator('.top-photos span').evaluateAll((all) =>
        all.map((element) => {
          const slant = Number.parseFloat(getComputedStyle(element).getPropertyValue('--slant'))
          const { left, right } = element.getBoundingClientRect()
          return Math.min(right - slant / 2, window.innerWidth) - Math.max(left + slant / 2, 0)
        })
      )
      expect(visible, `幅 ${width}px の写真`).toHaveLength(5)
      expect(Math.min(...visible) / Math.max(...visible), `幅 ${width}px の写真の幅の差`).toBeGreaterThan(0.95)
    }
  })

  test('ログイン前に、ほかのページから「ホーム」を押すと、帯の上端から見える', async ({ page }) => {
    // 背の低い画面（スマホの横向き）と、途中まで読んだところ。活動報告が1件も無くても長いページで試す
    for (const [width, height, scrolled] of [[844, 340, 0], [1366, 625, 400]]) {
      await page.setViewportSize({ width, height })
      await page.goto('/terms')
      await page.evaluate((y) => window.scrollTo(0, y), scrolled)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled)
      await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ホーム' }).click()
      await expect(page.locator('.top-header')).toBeVisible()
      await expect.poll(() => page.evaluate(() => window.scrollY), { message: `${width}x${height}` }).toBe(0)
    }
  })

  test('ログイン前の画面も、横にはみ出さない', async ({ page }) => {
    for (const path of ['/', '/auth/signin', '/auth/signup', '/auth/forgot-password', '/posts']) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }
  })
})

test('スマホの幅で、ホームの「やること」は帯と行が1つの箱になり、行のどこを押しても開く', async ({ page }) => {
  const title = uniqueTitle('やることの箱')
  const { id } = await withDatabase((prisma) => prisma.songPoll.create({ data: { title, candidates: { create: [{ title: '箱の曲' }] } }, select: { id: true } }))
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsNewMember(page)
  await page.goto('/')
  const row = page.getByRole('listitem').filter({ hasText: title })
  // 帯（「曲の投票をしてください」と「AIに頼む」）のすぐ下に、間を空けずに行が続く（帯とカードを別々に出すと、1件でも場所を取る）
  const band = page.getByText('曲の投票をしてください', { exact: true }).locator('xpath=..')
  // 2つの位置は、同じ時点で測る
  const gap = await row.locator('xpath=..').evaluate((list, bandNode) => {
    const [above, below] = [bandNode.getBoundingClientRect(), list.getBoundingClientRect()]
    return { y: Math.abs(below.top - above.bottom), x: Math.abs(below.left - above.left) }
  }, (await band.elementHandle())!)
  expect(gap.y).toBeLessThan(2)
  expect(gap.x).toBeLessThan(2)
  // 帯の「AIに頼む」は、そのまま押せる（行いっぱいに広げたリンクが、上にかぶっていない）
  await page.getByRole('button', { name: /^AIに頼む: まだ投票していない曲の投票/ }).click({ trial: true })
  // 題名の文字でなく、行の右下の余白を押しても開く
  const box = (await row.boundingBox())!
  await row.click({ position: { x: box.width - 6, y: box.height - 5 } })
  await expect(page).toHaveURL(`/songs/${id}`)
})

test('一覧の行の余白を押すと題名の先が開き、行の中の別のリンクは自分の先が開く', async ({ page }) => {
  const title = uniqueTitle('行を押す下書き')
  const { id } = await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
    return prisma.post.create({ data: { title, content: '本文', status: 'draft', youtubeUrls: [], videoUrls: [], images: [], userId }, select: { id: true } })
  })
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsAdminRole(page)
  await page.goto('/posts/drafts')
  const row = page.getByRole('listitem').filter({ hasText: title })
  // 行いっぱいに広げた題名のリンクの下にならない（下になると、「表示」を押しても編集の画面が開く）。
  // 字が小さいので、押せる範囲を広げてある。その端を押しても、「表示」の先が開く
  const show = row.getByRole('link', { name: '表示' })
  expect((await show.boundingBox())!.height).toBeGreaterThanOrEqual(24)
  await show.click({ position: { x: 2, y: 2 } })
  await expect(page).toHaveURL(`/posts/${id}`)
  await page.goto('/posts/drafts')
  const box = (await row.boundingBox())!
  await row.click({ position: { x: box.width - 6, y: 5 } })
  await expect(page).toHaveURL(`/posts/${id}/edit`)
  // はじめの設定の「このサイトですること」も、同じ形の行なので、余白で開く
  await page.goto('/start')
  const first = page.getByRole('listitem').filter({ hasText: '練習の出欠を答える' })
  await first.click({ position: { x: (await first.boundingBox())!.width - 6, y: 5 } })
  await expect(page).toHaveURL('/activity-schedules')
})

test('パソコンの幅で、ページの中のリンクを押して飛んだとき、見出しが上のメニューに隠れない', async ({ page }) => {
  const title = uniqueTitle('見出しへ飛ぶ')
  const { pollId, songPollId } = await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
    const poll = await prisma.poll.create({ data: { title, userId, options: { create: Array.from({ length: 12 }, (_, i) => ({ startsAt: new Date(Date.UTC(2035, 0, 1 + i, 13)) })) } }, select: { id: true } })
    const songPoll = await prisma.songPoll.create({ data: { title, userId, candidates: { create: Array.from({ length: 12 }, (_, i) => ({ title: `${i + 1}曲目` })) } }, select: { id: true } })
    return { pollId: poll.id, songPollId: songPoll.id }
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await loginAsNewMember(page)
  await page.goto(`/polls/${pollId}`)
  const answer = page.getByRole('heading', { name: '出欠を入力する' })
  // はじめから画面に入っていると、飛ばなくても通ってしまう
  await expect(answer).not.toBeInViewport()
  const toAnswer = page.getByRole('link', { name: '出欠を入力する' })
  await waitReady(toAnswer)
  await toAnswer.click()
  await expectBelowMenu(answer)
  // 上に戻ってもう一度押しても、飛ぶ
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(answer).not.toBeInViewport()
  await toAnswer.click()
  await expectBelowMenu(answer)
  await page.goto(`/songs/${songPollId}`)
  const addSong = page.getByRole('heading', { name: '候補を出す' })
  await expect(addSong).not.toBeInViewport()
  await page.getByRole('link', { name: '候補を出す »' }).click()
  await expectBelowMenu(addSong)
})

/** フッターのリンクから、画面を動かさずに別のページを開く（click() は、押す前に、リンクのある一番下まで動かしてしまう） */
async function openFromFooter(page: Page, name: string): Promise<void> {
  await page.getByRole('contentinfo').getByRole('link', { name }).evaluate((link: HTMLElement) => link.click())
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

test('「出欠を入力する」で飛んで回答を送ったあと、次に開いたページは上から出る', async ({ page }) => {
  const pollId = await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
    return (await prisma.poll.create({ data: { title: uniqueTitle('答えて移る'), userId, options: { create: Array.from({ length: 12 }, (_, i) => ({ startsAt: new Date(Date.UTC(2035, 0, 1 + i, 13)) })) } }, select: { id: true } })).id
  })
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsNewMember(page)
  await page.goto(`/polls/${pollId}`)
  const toAnswer = page.getByRole('link', { name: '出欠を入力する' })
  await waitReady(toAnswer)
  await toAnswer.click()
  const answer = page.locator('#answer')
  await answer.getByLabel('コメント').fill('行けます')
  await answer.getByRole('button', { name: '入力する' }).click()
  await expect(answer).toContainText('回答を保存しました')
  // ここが一番上だと、次のページを上に戻さなくても通ってしまう
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500)
  await openFromFooter(page, '使い方')
  await expect(page.getByRole('heading', { level: 1, name: '使い方' })).toBeInViewport()
})

test('ページの中へ飛ぶリンクを押してから、別のページへ行って戻ると、読み込み直さずに、見ていた所に戻る', async ({ page }) => {
  const title = uniqueTitle('飛んで戻る')
  const songPollId = await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
    return (await prisma.songPoll.create({ data: { title, userId, candidates: { create: Array.from({ length: 12 }, (_, i) => ({ title: `${i + 1}曲目` })) } }, select: { id: true } })).id
  })
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsAdminRole(page)
  const pages = [
    { path: '/', link: '管理 »', target: '管理メニュー' },
    { path: '/guide', link: '活動報告を書く', target: '活動報告を書く' },
    { path: `/songs/${songPollId}`, link: '候補を出す »', target: '候補を出す' },
  ]
  for (const { path, link, target } of pages) {
    await page.goto(path)
    const heading = page.getByRole('heading', { name: target, exact: true })
    await expect(heading).not.toBeInViewport()
    const jump = page.getByRole('main').getByRole('link', { name: link, exact: true })
    await waitReady(jump)
    await jump.click()
    await expect(page).toHaveURL(new RegExp(`${path}#`))
    await expect(heading).toBeInViewport()
    // 飛んだあとに少し動かす。動かさないと、見ていた所でなく `#` の先に戻っても、通ってしまう。
    // 動いた知らせを待つ。サイトはそれで位置を覚える（人が次を押すころには届いているが、テストはその前に移れてしまう）
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          window.addEventListener('scroll', resolve, { once: true })
          window.scrollBy({ top: -150, behavior: 'instant' })
        }),
    )
    const top = () => page.evaluate(() => Math.round(window.scrollY))
    const before = await top()
    // 読み込み直すと消える目印
    await page.evaluate(() => (document.body.dataset.kept = 'yes'))
    await openFromFooter(page, '利用規約')
    await page.goBack()
    await expect(heading).toBeInViewport()
    await expect.poll(top).toBe(before)
    await expect(page).toHaveURL(new RegExp(`${path}#`))
    await expect(page.locator('body')).toHaveAttribute('data-kept', 'yes')
  }
})

test('画面の準備の前にページの中へ飛んでも、飛ぶ前の履歴まで一度に戻ると、元のページが出る', async ({ page }) => {
  await loginAsNewMember(page)
  const release = await holdScripts(page)
  await page.goto('/guide', { waitUntil: 'commit' })
  const link = page.getByRole('navigation', { name: '目次' }).getByRole('link', { name: '出欠を答える' })
  await link.click()
  await expect(page).toHaveURL(/\/guide#/)
  await release(link)
  await openFromFooter(page, '利用規約')
  await page.evaluate(() => window.history.go(-2))
  await expect(page.getByRole('heading', { level: 1, name: '使い方' })).toBeVisible()
  await expect(page).toHaveURL(/\/guide$/)
})

test('スマホの幅では、管理者のホームの上に「管理 »」が出て、下にある管理メニューへ飛べる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsAdminRole(page)
  await page.goto('/')
  const jump = page.getByRole('link', { name: '管理 »' })
  const menu = page.getByRole('heading', { name: '管理メニュー' })
  await expect(menu).not.toBeInViewport()
  await jump.click()
  await expect(page).toHaveURL(/#admin-menu$/)
  await expect(menu).toBeInViewport()
  // 広い画面では、管理メニューが右に見えているので、出さない
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto('/')
  await expect(menu).toBeInViewport()
  await expect(jump).toBeHidden()
})

test('メンバーのホームには、「管理 »」を出さない', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsMember(page)
  await page.goto('/')
  await expect(page.getByRole('link', { name: '使い方 »' })).toBeVisible()
  await expect(page.getByRole('link', { name: '管理 »' })).toHaveCount(0)
})
