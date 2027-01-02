import { expect, type Page } from '@playwright/test'
import { withDatabase } from './database'
import { askBox, loginAsAdminRole, loginAsNewMember, pressAndAgree, pressByKey, uniqueTitle } from './helpers'
import { test } from './test'

/** 取り直しの分（? が付く）も含む */
const CHUNKS = '**/_next/static/chunks/**/*.js*'

async function createSongPoll(name: string): Promise<{ title: string; url: string }> {
  const title = uniqueTitle(name)
  const { id } = await withDatabase((prisma) => prisma.songPoll.create({ data: { title }, select: { id: true } }))
  return { title, url: `/songs/${id}` }
}
const slowNote = (page: Page) => page.getByText('読み込みが終わっていないので')
const removeButton = (page: Page) => page.getByRole('button', { name: 'この投票を削除' })

test('削除を押すと、確認の窓が出る。キャンセル・Esc・前のページへ戻るのどれでも、消えない', async ({ page }) => {
  await loginAsAdminRole(page)
  const { title, url } = await createSongPoll('消す投票')
  await page.goto('/songs')
  await page.getByRole('link', { name: title }).click()
  await page.waitForURL(url)

  const remove = removeButton(page)
  const box = askBox(page)
  const cancel = box.getByRole('button', { name: 'キャンセル' })
  await remove.click()
  await expect(box).toContainText('候補と票も消えます。')
  // Enter を続けて押しても、消えないほうが選ばれている
  await expect(cancel).toBeFocused()
  await cancel.click()
  await expect(box).toHaveCount(0)
  await expect(remove).toBeFocused()

  await remove.click()
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)

  await remove.click()
  await expect(box).toBeVisible()
  await page.goBack()
  await page.waitForURL('/songs')
  await expect(box).toHaveCount(0)

  // どれを選んでも残っている。「削除する」で消える
  await page.getByRole('link', { name: title }).click()
  await page.waitForURL(url)
  await pressByKey(remove)
  await box.getByRole('button', { name: '削除する' }).click()
  await page.waitForURL('/songs')
  await expect(page.getByRole('link', { name: title })).toHaveCount(0)
})

test('画面を動かすプログラムが届かなくても、確認の窓が出て、削除できる。読み込み直すよう知らせる', async ({ page }) => {
  await loginAsAdminRole(page)
  const { title, url } = await createSongPoll('届かない投票')
  await page.route(CHUNKS, (route) => route.abort())
  await page.goto(url)
  await expect(slowNote(page)).toBeVisible({ timeout: 15_000 })
  await removeButton(page).click()
  await askBox(page).getByRole('button', { name: 'キャンセル' }).click()
  await expect(askBox(page)).toHaveCount(0)
  await pressAndAgree(removeButton(page))
  await page.waitForURL('/songs')
  await expect(page.getByRole('link', { name: title })).toHaveCount(0)
})

test('入力欄のあるフォームの操作も、プログラムが届かなくても送れる', async ({ page }) => {
  // URL を作り直すので、このテスト専用の利用者を作る
  await loginAsNewMember(page)
  await page.route(CHUNKS, (route) => route.abort())
  await page.goto('/profile')
  const iphone = page.getByRole('link', { name: 'iPhone のカレンダーに登録' })
  const first = (await iphone.getAttribute('href'))!
  await pressAndAgree(page.getByRole('button', { name: 'URL を作り直す' }))
  await expect(iphone).not.toHaveAttribute('href', first)
  await expect(page.getByRole('status').filter({ hasText: 'URL を作り直しました' })).toBeVisible()
})

test('読み込み直しの知らせを押すと、同じ URL を ? のうしろも含めて開き直す', async ({ page }) => {
  // ページを開き直したときに、電波が戻る
  let opened = 0
  page.on('request', (request) => {
    if (request.isNavigationRequest()) opened++
  })
  await page.route(CHUNKS, (route) => (opened > 1 ? route.continue() : route.abort()))
  await page.goto('/auth/signin?callbackUrl=%2Fschedule')
  await expect(slowNote(page)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('link', { name: '読み込み直す' }).click()
  await expect(slowNote(page)).toHaveCount(0)
  expect(opened).toBe(2)
  expect(page.url()).toMatch(/\/auth\/signin\?callbackUrl=%2Fschedule$/)
})

test('電波が戻ったら、読み込み直さなくても動くようになる', async ({ page }) => {
  test.setTimeout(60_000)
  let online = false
  await page.route(CHUNKS, (route) => (online ? route.continue() : route.abort()))
  await page.goto('/auth/signin')
  await expect(slowNote(page)).toBeVisible({ timeout: 15_000 })
  online = true
  await expect(slowNote(page)).toHaveCount(0, { timeout: 30_000 })
  // 押すと動く
  await page.getByRole('button', { name: '表示', exact: true }).click()
  await expect(page.getByRole('button', { name: '隠す', exact: true })).toBeVisible()
})

test('しばらく待ってから失敗したプログラムも、電波が戻ったら動くようになる', async ({ page }) => {
  test.setTimeout(60_000)
  // 最初に動く分だけは届く。残りを待っている Next.js が、失敗を2回聞いてあきらめないかを見る
  const html = await (await page.request.get('/auth/signin')).text()
  const first = html.match(/"otherChunks":\[[^\]]*\]/)?.[0]
  expect(first).toBeTruthy()
  const isFirst = (url: string) => url.includes('/turbopack-') || first!.includes(new URL(url).pathname.replace('/_next/', ''))
  let online = false
  await page.route(CHUNKS, async (route) => {
    if (online || isFirst(route.request().url())) return route.continue()
    await new Promise((resolve) => setTimeout(resolve, 700))
    await route.abort()
  })
  await page.goto('/auth/signin')
  await expect(slowNote(page)).toBeVisible({ timeout: 15_000 })
  online = true
  await expect(slowNote(page)).toHaveCount(0, { timeout: 30_000 })
  await page.getByRole('button', { name: '表示', exact: true }).click()
  await expect(page.getByRole('button', { name: '隠す', exact: true })).toBeVisible()
})

test('CSS より先にプログラムが届かなかったときも、読み込み直さなくても動くようになる', async ({ page }) => {
  // Chrome は、CSS が届くまで <head> のスクリプトを動かさない。CSS が届くころに、電波が戻る
  let failed = 0
  let online = false
  await page.route(CHUNKS, (route) => {
    if (online) return route.continue()
    failed++
    return route.abort()
  })
  await page.route('**/_next/static/**/*.css*', async (route) => {
    await expect.poll(() => failed).toBeGreaterThan(0)
    online = true
    await route.continue()
  })
  await page.goto('/auth/signin')
  await expect(slowNote(page)).toHaveCount(0, { timeout: 15_000 })
  await page.getByRole('button', { name: '表示', exact: true }).click()
  await expect(page.getByRole('button', { name: '隠す', exact: true })).toBeVisible()
})

test('開いたあとに要るプログラムが届かなければ、エラーの画面を出す。電波が戻って読み込み直すと動く', async ({ page }) => {
  await loginAsAdminRole(page)
  // はじめのページのプログラムだけを通す
  const first = await (await page.request.get('/')).text()
  let online = false
  await page.route(CHUNKS, (route) => (online || first.includes(new URL(route.request().url()).pathname) ? route.continue() : route.abort()))
  await page.goto('/')
  await expect(slowNote(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'AIに頼む', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: '表示できませんでした' })).toBeVisible({ timeout: 15_000 })
  online = true
  await page.getByRole('button', { name: '読み込み直す' }).click()
  await expect(page.getByLabel('頼みたいこと')).toBeVisible({ timeout: 15_000 })
})

test('ボタンの操作がサーバーで失敗したら、エラーの画面を出す', async ({ page }) => {
  const { email } = await loginAsNewMember(page, 'admin')
  const changeRole = (role: string) => withDatabase((prisma) => prisma.user.update({ where: { email }, data: { role } }))
  await changeRole('site_admin')
  await page.goto('/posts/videos')
  // 開いている間に権限が変わると、押してもサーバーで断られる
  await changeRole('admin')
  await page.getByRole('button', { name: 'YouTube とつなぐ' }).click()
  await expect(page.getByRole('heading', { name: '表示できませんでした' })).toBeVisible()
  await expect(page.getByText('エラー番号:')).toBeVisible()
})

test('プログラムが届いた画面には、読み込み直しの知らせを出さない', async ({ page }) => {
  await loginAsAdminRole(page)
  const { url } = await createSongPoll('届く投票')
  await page.goto(url)
  await expect(slowNote(page)).toHaveCount(0)
})

test('窓を出す標準の機能（popover）を知らないブラウザでも、確認してから削除できる', async ({ page }) => {
  await loginAsAdminRole(page)
  const { url } = await createSongPoll('古いブラウザの投票')
  await page.addInitScript(() => {
    for (const name of ['popover', 'showPopover', 'hidePopover']) Reflect.deleteProperty(HTMLElement.prototype, name)
  })
  await page.goto(url)
  await expect(slowNote(page)).toHaveCount(0)
  await page.evaluate(() => {
    for (const element of document.querySelectorAll('[popover], [popovertarget]')) {
      element.removeAttribute('popover')
      element.removeAttribute('popovertarget')
    }
  })
  await expect(askBox(page)).toHaveCount(0)
  await removeButton(page).click()
  await askBox(page).getByRole('button', { name: 'キャンセル' }).click()
  await expect(askBox(page)).toHaveCount(0)
  await pressAndAgree(removeButton(page))
  await page.waitForURL('/songs')
})

test('ボタンの文字は選べない。削除のボタンは、指で押せる高さがある', async ({ page }) => {
  await loginAsAdminRole(page)
  const { url } = await createSongPoll('押せる大きさ')
  await page.goto(url)
  // iPhone では、選べる文字の上に指を少し長く置くと、押したことにならない
  const selectable = await page.locator('button, summary, .btn').evaluateAll((all) =>
    all
      .filter((element) => {
        const style = getComputedStyle(element)
        return (style.getPropertyValue('user-select') || style.getPropertyValue('-webkit-user-select')) !== 'none'
      })
      .map((element) => element.textContent),
  )
  expect(selectable).toEqual([])
  expect((await removeButton(page).boundingBox())!.height).toBeGreaterThanOrEqual(40)
})

test('縦に並んだ「外す」は、端を押しても、隣の人を外すボタンにならない', async ({ page }) => {
  await loginAsAdminRole(page)
  const title = uniqueTitle('並んだ担当')
  const players = ['一人目', '二人目', '三人目']
  const { id } = await withDatabase((prisma) =>
    prisma.songPoll.create({
      data: { title, candidates: { create: { title: '曲ア', parts: { create: players.map((player, index) => ({ player, instrument: ['vocal', 'guitar', 'bass'][index] })) } } } },
      select: { id: true },
    }),
  )
  await page.goto(`/songs/${id}`)
  await page.getByRole('button', { name: /曲ア の担当と投票した人/ }).click()
  const remove = page.getByRole('button', { name: /を外す$/ })
  await expect(remove).toHaveCount(players.length)
  // 指で押す画面（Mobile Chrome）では、ボタンを大きくしている
  const wrong = await remove.evaluateAll((all) =>
    all.flatMap((button) => {
      button.scrollIntoView({ block: 'center' })
      const { x, y, width, height } = button.getBoundingClientRect()
      return [0.05, 0.5, 0.95].map((at) => document.elementFromPoint(x + width / 2, y + height * at)).filter((hit) => hit !== button)
    }).length,
  )
  expect(wrong).toBe(0)
})
