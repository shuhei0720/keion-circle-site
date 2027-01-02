import { expect, type Locator } from '@playwright/test'
import { instantToWallClock } from '@/lib/wallclock'
import { withDatabase } from './database'
import { askBox, cutActions, holdScripts, loginAsAdminRole, loginAsMember, loginAsSiteAdmin, logOut, newPageAs, pressAndAgree, pressByKey, slowActions, tapAt, uniqueTitle, waitReady } from './helpers'
import { test } from './test'
import { E2E_USERS } from './users'

test.describe('活動報告を探す', () => {
  test('下のほうの報告を開き、コメントを送ってから戻っても、見ていた所に戻る', async ({ page }) => {
    const title = uniqueTitle('送って戻る')
    await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
      // 昔の日付にする。今の日付だと、ほかの試しが見る一覧の1ページ目が、この報告で埋まる
      await prisma.post.createMany({ data: Array.from({ length: 40 }, (_, index) => ({ title: `${title} ${index}番`, createdAt: new Date(Date.UTC(2020, 0, 1 + index)), content: '本文', status: 'published' as const, youtubeUrls: [], videoUrls: [], images: [], userId })) })
    })
    await page.setViewportSize({ width: 1280, height: 720 })
    await loginAsMember(page)
    // ほかの試しの報告が割り込まないように、探した結果の一覧で比べる
    await page.goto(`/posts?q=${encodeURIComponent(title)}`)
    const row = page.getByRole('main').getByRole('listitem').last().getByRole('link', { name: title })
    await waitReady(row)
    await row.scrollIntoViewIfNeeded()
    const top = async () => (await row.boundingBox())!.y
    const [before, scrolled, name] = [await top(), await page.evaluate(() => window.scrollY), await row.innerText()]
    await row.click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    // 開いた報告は、一覧で見ていた所までは送れない（送れる長さだと、ブラウザが戻すだけで合ってしまう）
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThan(scrolled - 200)
    const send = page.getByRole('button', { name: 'コメントする' })
    await waitReady(send)
    await page.getByLabel('コメントを書く').fill('見たよ')
    await send.click()
    await expect(page.locator('#comments')).toContainText('見たよ')
    await page.goBack()
    await expect(row).toBeInViewport()
    expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(2)
  })

  test('課題曲の曲名で探して、報告を開き、戻ると結果に戻る。ログインしていないと、課題曲では見つからない', async ({ page, browser }) => {
    const title = uniqueTitle('探される報告')
    // ほかの試しの曲と重ならない名前。画面にはカタカナで書いてある
    const song = `ロビンソン${Date.now()}`
    await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
      const event = await prisma.event.create({ data: { title: uniqueTitle('探されるライブ'), content: '', songs: JSON.stringify([{ title: song, sheetUrl: '', youtubeUrl: '', parts: [] }]) }, select: { id: true } })
      await prisma.post.create({ data: { title, content: '本文', status: 'published', youtubeUrls: [], videoUrls: [], images: [], userId, eventId: event.id } })
    })
    const query = song.replace('ロビンソン', 'ろびんそん')
    await loginAsMember(page)
    await page.goto('/posts')
    await page.getByRole('searchbox', { name: '活動報告を探す' }).fill(query)
    await page.getByRole('button', { name: '探す' }).click()
    await expect(page.getByRole('status').filter({ hasText: '1件' })).toBeVisible()
    await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: title })).toContainText(`課題曲: ${song}`)
    await page.getByRole('main').getByRole('link', { name: title }).click()
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('searchbox', { name: '活動報告を探す' })).toHaveValue(query)
    await expect(page.getByRole('main').getByRole('link', { name: title })).toBeVisible()
    await page.getByRole('link', { name: '検索をやめる' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '活動報告', exact: true })).toBeVisible()
    await expect(page.getByRole('searchbox', { name: '活動報告を探す' })).toHaveValue('')

    const guest = await (await browser.newContext()).newPage()
    await guest.goto(`/posts?q=${encodeURIComponent(query)}`)
    await expect(guest.getByRole('status').filter({ hasText: '見つかりませんでした' })).toBeVisible()
    await expect(guest.getByText('ログインすると、課題曲と場所でも探せます')).toBeVisible()
    await guest.context().close()
  })
})

test.describe('活動報告', () => {
  test('「公開する」は、確かめてから公開する。題名が空のままでは聞かず、窓を開かずに送ろうとしても聞く', async ({ page }) => {
    const title = uniqueTitle('確かめてから公開')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    const publish = page.getByRole('button', { name: '公開する' })
    await waitReady(publish)
    // 題名が空なら、ブラウザが欄を知らせる。「はい」と答えさせてから断らない
    await publish.click()
    await expect(askBox(page)).toBeHidden()
    await page.getByLabel('題名').fill(title)
    await publish.click()
    await expect(askBox(page)).toContainText('公開しますか？')
    await expect(askBox(page)).toContainText('メンバーにお知らせメールが届きます')
    await pressByKey(askBox(page).getByRole('button', { name: 'キャンセル' }))
    await expect(askBox(page)).toBeHidden()
    // 欄の Enter で送ろうとすると、ブラウザは、閉じた窓の中の送信ボタンを押したことにする。そのときも、送らずに聞く
    await page.locator('form [popover] button[type="submit"]').evaluate((button: HTMLButtonElement) => button.click())
    await expect(askBox(page)).toContainText('公開しますか？')
    await expect(page).toHaveURL('/posts/new')
    await askBox(page).getByRole('button', { name: '公開する' }).click()
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
  })

  test('管理者が書いた報告が一覧に出て、メンバーがいいねとコメントをできる', async ({ page, browser }) => {
    const title = uniqueTitle('活動報告')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('本文').fill('サビのキメが揃ってきました。\n参考: https://example.com/score')
    await page.getByLabel('YouTube').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
    await page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true }).check()
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()

    // 本文の URL はリンクになり、YouTube は押すまで読み込まない
    await expect(page.getByRole('link', { name: 'https://example.com/score' })).toBeVisible()
    await expect(page.locator('iframe')).toHaveCount(0)
    await page.getByRole('button', { name: /YouTube.*再生/ }).click()
    await expect(page.locator('iframe[src*="youtube-nocookie.com/embed/aqz-KE-bpKQ"]')).toBeVisible()

    // 未ログインでも一覧から読める。コメント欄は出ない
    const guest = await (await browser.newContext()).newPage()
    await guest.goto('/posts')
    await guest.getByRole('link', { name: title }).first().click()
    await expect(guest).toHaveURL(postUrl)
    await expect(guest.getByRole('button', { name: 'コメントする' })).toHaveCount(0)
    await expect(guest.getByText('コメントするにはログインしてください')).toBeVisible()
    await guest.context().close()

    // メンバーがいいねとコメント
    const member = await newPageAs(browser, 'member')
    await member.goto(postUrl)
    const like = member.getByRole('button', { name: /いいね/ })
    await waitReady(like)
    await slowActions(member, postUrl, 900)
    const start = await member.evaluate(() => performance.now())
    await tapAt(like, start)
    await expect(like).toHaveText(/いいね済み.*1/)
    // 続けて押しても、取り消したことにならない（返事を待つ間も、遅い返事が来たあとも）
    expect(await tapAt(like, start + 600)).toBe(false)
    await expect(like).toHaveAttribute('aria-disabled', 'false')
    expect(await tapAt(like, start + 1_200)).toBe(false)
    await member.unroute(postUrl)
    await expect(like).toHaveText(/いいね済み.*1/)
    await member.getByLabel('コメントを書く').fill('おつかれさまでした！')
    await member.getByRole('button', { name: 'コメントする' }).click()
    await expect(member.getByRole('heading', { name: 'コメント (1)' })).toBeVisible()
    // 送ったあとは、入力欄が空に戻る（続けて書ける）
    await expect(member.getByLabel('コメントを書く')).toHaveValue('')
    // メンバーには、編集と削除が出ない
    await expect(member.getByRole('link', { name: '編集', exact: true })).toHaveCount(0)
    // もう一度押すと、いいねを取り消せる
    await member.getByRole('button', { name: /いいね/ }).click()
    await expect(member.getByRole('button', { name: /いいね.*0/ })).toBeVisible()
    // 一覧には、コメントの数が出る。押すと、コメントへ移る
    await member.goto('/posts')
    await member.getByRole('article').filter({ hasText: title }).getByRole('link', { name: 'コメント 1件' }).click()
    await expect(member).toHaveURL(`${postUrl}#comments`)
    await member.context().close()

    // 管理者が編集して、削除する
    await page.goto(postUrl)
    await page.getByRole('link', { name: '編集', exact: true }).click()
    await page.getByLabel('本文').fill('書き直しました')
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(postUrl)
    await expect(page.getByText('書き直しました')).toBeVisible()
    await pressAndAgree(page.getByRole('button', { name: 'この報告を削除' }))
    await page.waitForURL('/posts')
    expect((await page.goto(postUrl))?.status()).toBe(404)
  })

  test('報告を書く画面で、報告がまだの予定を選べる', async ({ page }) => {
    const title = uniqueTitle('報告を選ぶ練習')
    await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title, content: '', date: instantToWallClock(new Date()) } }))
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByRole('navigation', { name: '予定から書く' }).getByRole('link', { name: title }).click()
    await expect(page).toHaveURL(/\/activity-schedules\/c[a-z0-9]+\/report$/)
    await expect(page.getByLabel('題名')).toHaveValue(new RegExp(title))
  })

  test('遅い回線で、画面の準備が終わる前に選んだ参加メンバーも失わない', async ({ page }) => {
    const title = uniqueTitle('準備の前に選ぶ')
    await loginAsAdminRole(page)
    const release = await holdScripts(page)
    await page.goto('/posts/new', { waitUntil: 'commit' })
    const [first, second] = [E2E_USERS.member, E2E_USERS.member2].map(({ name }) => page.getByRole('checkbox', { name, exact: true }))
    await first.check()
    await release(page.getByRole('button', { name: '公開する' }))
    await second.check()
    await expect(first).toBeChecked()
    await expect(page.getByLabel('本文')).toHaveValue(new RegExp(`👥 参加メンバー\n[^🎵]*${E2E_USERS.member.name}`))
    await expect(page.getByLabel('本文')).toHaveValue(new RegExp(`👥 参加メンバー\n[^🎵]*${E2E_USERS.member2.name}`))
    await page.getByLabel('題名').fill(title)
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    for (const { name } of [E2E_USERS.member, E2E_USERS.member2]) await expect(page.getByRole('article')).toContainText(name)
  })

  test('予定を選ばずに書くときも、見出しが入っている。何も書かなかった見出しは、公開すると消える', async ({ page }) => {
    const title = uniqueTitle('見出し')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    const body = page.getByLabel('本文')
    await expect(body).toHaveValue(/^📅 日時: \n📍 場所: \n👥 参加メンバー\n\n🎵 曲\n\n\n📝 当日の様子\n\n\n💭 次回に向けて\n$/)
    await body.fill((await body.inputValue()).replace('📝 当日の様子\n', '📝 当日の様子\n新曲を合わせました。'))
    await page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true }).check()
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const report = page.getByRole('article')
    await expect(report).toContainText(/👥 参加メンバー\s+.+\s+📝 当日の様子\s+新曲を合わせました。/)
    await expect(report).not.toContainText(/日時|場所|🎵|次回に向けて/)
    // 本文に全員の名前があるので、写真の下に同じ名前をもう一度並べない
    await expect(page.getByText(/^参加メンバー（/)).toHaveCount(0)
    // 本文に名前の無い報告では、下の行に出す（だれが参加したかが、どこにも出なくならないように）
    await withDatabase((prisma) => prisma.post.update({ where: { id: page.url().split('/').pop()! }, data: { content: '📝 当日の様子\n新曲を合わせました。' } }))
    await page.reload()
    await expect(page.getByText(`参加メンバー（1名）: ${E2E_USERS.member.name}`)).toBeVisible()
  })

  test('書いている途中で画面を閉じても、続きから書ける。公開したら、新しい報告は空で始まる', async ({ page }) => {
    const title = uniqueTitle('書きかけ')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('本文').fill('1行目\n2行目')
    await page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true }).check()
    await page.getByLabel(/^写真を選ぶ/).setInputFiles('e2e/fixtures/photo.jpg')
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
    // 手が止まってから少しあとに残る
    await expect.poll(() => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('bold-post:'))?.[1] ?? '')).toContain('/storage/')

    await page.reload()
    await expect(page.getByText('書きかけの続きです。')).toBeVisible()
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await expect(page.getByLabel('本文')).toHaveValue('1行目\n2行目')
    await expect(page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true })).toBeChecked()
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible()
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('link', { name: '写真 1 を開く' })).toBeVisible()
    await page.goto('/posts')
    const entry = page.getByRole('article').filter({ hasText: title })
    await expect(entry).toContainText('📷 1枚')
    await expect(entry.getByRole('img', { name: '写真', exact: true })).toBeVisible()

    await page.goto('/posts/new')
    await expect(page.getByLabel('題名')).toHaveValue('')
    await expect(page.getByText('書きかけの続きです。')).toHaveCount(0)
  })

  test('続きを出す前に打った文字で、残っている書きかけを上書きしない', async ({ page }) => {
    const title = uniqueTitle('上書きしない')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    const kept = () => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('bold-post:'))?.[1] ?? '')
    await page.getByLabel('題名').fill(title)
    await expect.poll(kept).toContain(title)
    // 遅い端末では、書きかけを読むより先に打てる。読む直前に打った形にする
    await page.addInitScript(() => {
      const read = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        const input = document.querySelector<HTMLInputElement>('#post-title')
        if (key.startsWith('bold-post:') && input) {
          input.value = '先に打った文字'
          input.dispatchEvent(new Event('input', { bubbles: true }))
        }
        return read.call(this, key)
      }
    })
    await page.reload()
    await expect(page.getByText('書きかけの続きです。')).toBeVisible()
    await expect(page.getByLabel('題名')).toHaveValue(title)
    expect(await kept()).toContain(title)
  })

  test('ログアウトのとき: ほかのタブで開いたままの報告からも、画面の準備の前に押したときも、書きかけが端末に残らない', async ({ page }) => {
    const keptPosts = () => page.evaluate(() => Object.entries(localStorage).flatMap(([key, value]) => (key.startsWith('bold-post:') ? [value] : [])))
    await loginAsAdminRole(page)
    const other = await page.context().newPage()
    const write = async () => {
      await other.goto('/posts/new')
      await other.getByLabel('題名').fill('見せない題名')
      await expect.poll(async () => (await keptPosts()).join()).toContain('見せない題名')
    }
    await write()
    await logOut(page)
    await waitReady(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ログイン' }))
    // 開いたままの欄を触ったときにも、残そうとする
    await other.getByLabel('題名').fill('あとから書いた題名')
    await other.goto('/guide')
    expect(await keptPosts()).toEqual([])

    await loginAsAdminRole(page)
    await write()
    await other.close()
    const release = await holdScripts(page)
    await page.goto('/profile', { waitUntil: 'commit' })
    await page.getByRole('button', { name: 'ログアウト' }).click()
    await page.waitForURL((url) => url.pathname === '/', { waitUntil: 'commit' })
    await release(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ログイン' }))
    await expect.poll(keptPosts).toEqual([])
  })

  test('画面の準備の前に選ぶ画面を開いても、選んだ写真と動画が、書きかけの続きに付く', async ({ page }) => {
    // 写真を2回と、動画を送る
    test.setTimeout(120_000)
    const title = uniqueTitle('準備の前に選ぶ')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel(/^写真を選ぶ/).setInputFiles('e2e/fixtures/photo.jpg')
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('bold-post:'))?.[1] ?? '')).toContain('/storage/')
    const photos = () => page.locator('input[name="images"]').evaluateAll((fields) => fields.map((field) => (field as HTMLInputElement).value))
    const [before] = await photos()

    const release = await holdScripts(page)
    await page.goto('/posts/new', { waitUntil: 'commit' })
    const choose = async (button: string) => {
      const opened = page.waitForEvent('filechooser')
      await page.getByText(button, { exact: true }).click()
      return opened
    }
    const [photo, video] = [await choose('写真を選ぶ'), await choose('動画を選ぶ')]
    await release(page.getByRole('button', { name: '公開する' }))
    await expect(page.getByText('書きかけの続きです。')).toBeVisible()
    await photo.setFiles('e2e/fixtures/photo.jpg')
    await video.setFiles('e2e/fixtures/iphone-spatial.mov')
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await expect(page.getByRole('button', { name: '写真 2 を外す' })).toBeVisible({ timeout: 30_000 })
    // 新しい写真は、続きの写真のうしろに付く
    expect((await photos())[0]).toBe(before)
    await expect(page.getByText('写真・動画の送信が終わるまで保存できません。')).toHaveCount(0, { timeout: 30_000 })
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByRole('link', { name: '写真 2 を開く' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^動画.*を再生する$/ })).toHaveCount(1)
  })

  test('画面の準備の前に選び終えた写真も、準備のあとに付く', async ({ page }) => {
    await loginAsAdminRole(page)
    const release = await holdScripts(page)
    await page.goto('/posts/new', { waitUntil: 'commit' })
    await page.getByLabel(/^写真を選ぶ/).setInputFiles('e2e/fixtures/photo.jpg')
    await release(page.getByRole('button', { name: '公開する' }))
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 20_000 })
  })

  test('保存を送っている途中で写真を外しても、「キャンセル」で移っても、公開された報告の写真は消えない', async ({ page }) => {
    const title = uniqueTitle('送る途中でやめる')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel(/^写真を選ぶ/).setInputFiles('e2e/fixtures/photo.jpg')
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
    const photo = await page.locator('input[name="images"]').inputValue()
    // 公開の操作だけを、サーバーに届く前で止めておく。そのあとの操作は、先に届く
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const sent: string[] = []
    await page.route('**/*', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      sent.push(route.request().url())
      if (sent.length === 1) await held
      await route.continue()
    })
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await expect.poll(() => sent).toHaveLength(1)
    // 送ったあとに外しても、送った内容は変わらない
    await page.getByRole('button', { name: '写真 1 を外す' }).click()
    // 聞かずに移る
    await page.getByRole('link', { name: 'キャンセル' }).click()
    release()
    // 画面が移るのは、保存の返事が届いてから
    await page.waitForURL((url) => url.pathname !== '/posts/new')
    await expect.poll(() => withDatabase((prisma) => prisma.post.count({ where: { title, status: 'published' } }))).toBe(1)
    // 写真を消す頼みを送っていない
    expect(sent).toHaveLength(1)
    expect((await page.request.get(photo)).status()).toBe(200)
  })

  test('書いている画面を開いたまま、ほかのタブで人が替わっても、前の人の書きかけは次の人に出ない', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill('前の人の題名')
    const other = await page.context().newPage()
    await other.goto('/')
    await logOut(other)
    await loginAsSiteAdmin(other)
    // 同じ画面への移動では、欄の中身がそのまま残りうる
    await page.getByRole('link', { name: '活動報告を書く' }).first().click()
    await expect(page.getByLabel('題名')).toHaveValue('')
    await page.getByRole('button', { name: '全員を選ぶ' }).click()
    await expect.poll(() => page.evaluate(() => Object.values(localStorage).join())).toContain('participantIds')
    expect(await page.evaluate(() => Object.values(localStorage).join())).not.toContain('前の人の題名')
  })

  test('続きを消したタブで触っても、ほかのタブの書きかけは消えない', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    const kept = () => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('bold-post:'))?.[1] ?? '')
    await page.getByLabel('題名').fill('先の題名')
    await expect.poll(kept).toContain('先の題名')
    await page.reload()
    await expect(page.getByText('書きかけの続きです。')).toBeVisible()
    await page.getByLabel('題名').fill('')
    await expect.poll(kept).toBe('')
    const other = await page.context().newPage()
    await other.goto('/posts/new')
    await other.getByLabel('題名').fill('ほかのタブの題名')
    await expect.poll(kept).toContain('ほかのタブの題名')
    // 中身は変わらないが、確かめ直しは起きる
    await page.getByRole('button', { name: 'すべて外す' }).click()
    await page.goto('/guide')
    expect(await kept()).toContain('ほかのタブの題名')
  })

  test('書きかけは、「最初から書く」と「キャンセル」で消せる。編集では、保存した内容に戻る', async ({ page }) => {
    const title = uniqueTitle('書きかけを消す')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    const kept = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('bold-post:')).length)
    await page.getByLabel('題名').fill('消す題名')
    await expect.poll(kept).toBe(1)
    await page.reload()
    await pressAndAgree(page.getByRole('button', { name: '最初から書く' }))
    await expect(page.getByLabel('題名')).toHaveValue('')
    expect(await kept()).toBe(0)

    await page.getByLabel('題名').fill(title)
    await page.getByLabel('本文').fill('保存した本文')
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()

    await page.getByRole('link', { name: '編集', exact: true }).click()
    await page.getByLabel('本文').fill('直しかけ')
    await expect.poll(kept).toBe(1)
    await page.reload()
    await expect(page.getByLabel('本文')).toHaveValue('直しかけ')
    // 確認の窓でやめると、画面も書きかけも残る
    const declines = async (button: Locator, no: string, body: string) => {
      await button.click()
      await pressByKey(askBox(page).getByRole('button', { name: no }))
      await expect(askBox(page)).toHaveCount(0)
      await expect(page.getByLabel('本文')).toHaveValue(body)
      expect(await kept()).toBe(1)
    }
    await declines(page.getByRole('button', { name: '保存した内容に戻す' }), 'キャンセル', '直しかけ')
    await pressAndAgree(page.getByRole('button', { name: '保存した内容に戻す' }))
    await expect(page.getByLabel('本文')).toHaveValue('保存した本文')

    await page.getByLabel('本文').fill('やめる直し')
    await expect.poll(kept).toBe(1)
    const cancel = page.getByRole('link', { name: 'キャンセル' })
    await declines(cancel, '書き続ける', 'やめる直し')
    await pressByKey(cancel)
    await askBox(page).getByRole('button', { name: '消して戻る' }).click()
    await page.waitForURL(postUrl)
    expect(await kept()).toBe(0)
  })

  test('写真は1枚送り終えるたびに残る。選んでいる間に読み込み直されたことも、続きから書くときに知らせる', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(uniqueTitle('途中まで送った'))
    // 2枚目は、届く前で止めておく
    let sent = 0
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/api/media/images', async (route) => {
      if (++sent === 2) await held
      // 止めている間に使っていないものを片付けさせても、写真は空にならない
      else await page.requestGC()
      await route.continue().catch(() => undefined)
    })
    await page.getByLabel(/^写真を選ぶ/).setInputFiles(['e2e/fixtures/photo.jpg', 'e2e/fixtures/photo.jpg'])
    await expect(page.getByText('写真を送信中…（残り 1 枚）')).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('bold-post:'))?.[1] ?? '')).toContain('/storage/')

    // 端末がページを捨てたときは、ページを離れる知らせが来ない。選んでいる途中の印が残ったままの状態を作る
    await page.evaluate(() => window.addEventListener('pagehide', () => sessionStorage.setItem('bold-picking:写真', location.pathname)))
    await page.reload()
    release()
    await expect(page.getByText('書きかけの続きです。')).toBeVisible()
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible()
    await expect(page.getByText('写真を選んでいる間に、ページが読み込み直されました。')).toBeVisible()
  })

  test('ほかのタブで同じ書きかけを開いて「最初から書く」を押しても、写真は消えず、公開できる', async ({ page, context }) => {
    const title = uniqueTitle('2つのタブ')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel(/^写真を選ぶ/).setInputFiles('e2e/fixtures/photo.jpg')
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
    const kept = () => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('bold-post:'))?.[1] ?? '')
    await expect.poll(kept).toContain('/storage/')

    const other = await context.newPage()
    const discards: string[] = []
    other.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/posts/new')) discards.push(request.url())
    })
    await other.goto('/posts/new')
    await pressAndAgree(other.getByRole('button', { name: '最初から書く' }))
    await expect(other.getByLabel('題名')).toHaveValue('')
    // 何も書いていないタブを触っても、もとのタブの書きかけは消えない
    await page.getByLabel('本文').fill('続き')
    await expect.poll(kept).toContain('続き')
    await other.getByLabel('題名').click()
    await other.getByRole('navigation').getByRole('link', { name: 'メンバー' }).first().click()
    await other.waitForURL('/users')
    expect(await kept()).toContain('続き')
    expect(discards).toEqual([])

    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    const photo = page.getByRole('link', { name: '写真 1 を開く' }).locator('img')
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
    expect(await kept()).toBe('')
  })

  test('保存に失敗したら書きかけは残り、送っている間にほかのページへ移っても、保存できたら消える', async ({ page }) => {
    const title = uniqueTitle('送っている間に移る')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    const kept = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('bold-post:')).length)
    await page.getByLabel('題名').fill(title)
    await cutActions(page, '**/posts/new')
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await expect(page.getByRole('alert').filter({ hasText: '通信が切れて' })).toBeVisible()
    expect(await kept()).toBe(1)
    await page.unroute('**/posts/new')

    // サーバーでは保存できていて、返事だけが遅い
    let answer = () => {}
    const slow = new Promise<void>((resolve) => (answer = resolve))
    await page.route('**/posts/new', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      const response = await route.fetch({ maxRedirects: 0 })
      await slow
      await route.fulfill({ response })
    })
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await expect(page.getByRole('button', { name: '保存中…' }).first()).toBeVisible()
    await page.getByRole('navigation').getByRole('link', { name: 'メンバー' }).first().click()
    answer()
    await expect.poll(kept).toBe(0)
  })

  test('写真の1枚目を選び直せて、一覧からいいねできる', async ({ page, browser }) => {
    const title = uniqueTitle('1枚目')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    for (const number of [1, 2]) {
      await page.getByLabel(/^写真を選ぶ/).setInputFiles('e2e/fixtures/photo.jpg')
      await expect(page.getByRole('button', { name: `写真 ${number} を外す` })).toBeVisible({ timeout: 30_000 })
    }
    const images = () => page.locator('input[type="hidden"][name="images"]').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
    const [first, second] = await images()
    await page.getByRole('button', { name: '写真 2 を1枚目にする' }).click()
    expect(await images()).toEqual([second, first])
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()

    const member = await newPageAs(browser, 'member')
    await member.goto('/posts')
    const entry = member.locator('article').filter({ hasText: title })
    await expect(entry.locator('.album img').first()).toHaveAttribute('src', new RegExp(encodeURIComponent(second).slice(-40)))
    await entry.getByRole('button', { name: /いいね/ }).click()
    await expect(entry.getByRole('button', { name: /いいね.*1/ })).toHaveAttribute('aria-pressed', 'true')
    // 印は、返事を待たずに変わる。保存が終わってから移る
    await expect(entry.getByRole('button', { name: /いいね/ })).toHaveAttribute('aria-disabled', 'false')
    await member.goto(postUrl)
    await expect(member.getByRole('button', { name: /いいね.*1/ })).toHaveAttribute('aria-pressed', 'true')
    await member.context().close()

    // ログインしていない人には、数だけが出る
    const guest = await (await browser.newContext()).newPage()
    await guest.goto('/posts')
    await expect(guest.locator('article').filter({ hasText: title })).toContainText('いいね (1)')
    await expect(guest.getByRole('button', { name: /いいね/ })).toHaveCount(0)
    await guest.context().close()
  })

  test('存在しないページ番号を開くと、最後のページへ送られる（空の一覧を出さない）', async ({ page }) => {
    await page.goto('/posts?page=9999')
    await expect(page).not.toHaveURL(/page=9999/)
    await expect(page).toHaveURL(/\/posts(\?page=\d+)?$/)
    await expect(page.getByRole('heading', { level: 1, name: '活動報告' })).toBeVisible()
    await expect(page.locator('article.entry').first()).toBeVisible()
  })

  test('通信が切れても、エラー画面に変わらず、書いた内容は消えない。つながれば、そのまま保存・削除できる', async ({ page }) => {
    await loginAsAdminRole(page)
    const title = uniqueTitle('通信が切れる')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('本文').fill('長い本文')
    await cutActions(page, '**/posts/new')
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await expect(page.getByRole('alert').filter({ hasText: '通信が切れて' })).toBeVisible()
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await expect(page.getByLabel('本文')).toHaveValue('長い本文')
    await page.unroute('**/posts/new')
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)

    // 結果を返さないボタン（削除など）も同じ。書きかけのコメントも残る
    await page.getByLabel('コメント').fill('書きかけ')
    await cutActions(page, '**/posts/c*')
    await pressAndAgree(page.getByRole('button', { name: 'この報告を削除' }))
    await expect(askBox(page)).toContainText('通信が切れて')
    await pressByKey(askBox(page).getByRole('button', { name: '閉じる' }))
    await expect(page.getByLabel('コメント')).toHaveValue('書きかけ')
    await page.unroute('**/posts/c*')
    await pressAndAgree(page.getByRole('button', { name: 'この報告を削除' }))
    await page.waitForURL('/posts')
  })

  test('入力に誤りがあっても、書いた内容は消えない。直せばそのまま保存できる', async ({ page }) => {
    const title = uniqueTitle('入力の確認')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('本文').fill('長い本文を書いたあとで、\nURL を1つ間違えました。')
    await page.getByLabel('YouTube').fill('https://example.com/not-youtube')
    await page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true }).check()
    await page.getByRole('button', { name: '下書き保存' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'YouTube の URL として読めません' })).toBeVisible()
    await expect(page).toHaveURL('/posts/new')

    // 書いた内容は、そのまま残っている
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await expect(page.getByLabel('本文')).toHaveValue('長い本文を書いたあとで、\nURL を1つ間違えました。')
    await expect(page.getByLabel('YouTube')).toHaveValue('https://example.com/not-youtube')
    await expect(page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true })).toBeChecked()

    // 間違えたところだけ直せば、押したボタンのとおり（下書き）に保存される
    await page.getByLabel('YouTube').fill('')
    await page.getByRole('button', { name: '下書き保存' }).click()
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByText('下書き').first()).toBeVisible()
    await expect(page.getByText('URL を1つ間違えました。')).toBeVisible()
  })

  test('題名の欄で Enter を押しても、公開されない', async ({ page }) => {
    const title = uniqueTitle('Enter')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('題名').press('Enter')
    // 送られていれば、報告のページへ移るか、ボタンが「保存中…」になる
    await expect(page.getByRole('button', { name: '公開する' })).toBeEnabled()
    await page.goto('/posts')
    await expect(page.getByRole('link', { name: title })).toHaveCount(0)
  })

  test('コメントを上限の文字数まで書いても、改行を2文字と数えて断られない', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(uniqueTitle('長いコメント'))
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const comment = `${uniqueTitle('改行')}\n<Aメロ>を練習\n`
    await page.getByLabel('コメントを書く').fill(comment + 'あ'.repeat(1000 - comment.length))
    await page.getByRole('button', { name: 'コメントする' }).click()
    await expect(page.getByLabel('コメントを書く')).toHaveValue('')
    // < > で囲んだ文字も、消えずに出る
    await expect(page.getByText('<Aメロ>を練習').last()).toBeVisible()
  })

  test('2人が同じ報告を同時に編集すると、あとから保存した人は止められ、先の人の変更が残る', async ({ page, browser }) => {
    const title = uniqueTitle('同時編集')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('本文').fill('最初の本文')
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()

    // 2人が、同じ時点の編集画面を開く
    await page.goto(`${postUrl}/edit`)
    const other = await newPageAs(browser, 'siteAdmin')
    await other.goto(`${postUrl}/edit`)

    // 先に、もう1人が保存する
    await other.getByLabel('本文').fill('先に保存した人の本文')
    await other.getByRole('button', { name: '更新する' }).click()
    await other.waitForURL(postUrl)
    await other.context().close()

    // あとから保存しようとすると止められる。書いた内容は残っているので、控えられる
    await page.getByLabel('本文').fill('あとから保存しようとした本文')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'この報告が更新されました' })).toBeVisible()
    await expect(page.getByLabel('本文')).toHaveValue('あとから保存しようとした本文')

    // 先の人の変更は消えていない
    await page.goto(postUrl)
    await expect(page.getByText('先に保存した人の本文')).toBeVisible()

    // 読み込み直した編集画面からは、保存できる
    await page.goto(`${postUrl}/edit`)
    await page.getByLabel('本文').fill('読み込み直してから保存した本文')
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(postUrl)
    await expect(page.getByText('読み込み直してから保存した本文')).toBeVisible()
  })
})
