import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { askBox, loginAsAdminRole, newPageAs, pressAndAgree, uniqueTitle } from './helpers'
import { test } from './test'

const PHOTO = fileURLToPath(new URL('./fixtures/photo.jpg', import.meta.url))

/** 報告を公開して、そのページを開く（ログイン済みの管理者で呼ぶ） */
async function publishPost(page: Page, label: string, photos = 0): Promise<void> {
  await page.goto('/posts/new')
  await page.getByLabel('題名').fill(uniqueTitle(label))
  for (let n = 1; n <= photos; n++) {
    await page.getByLabel(/^写真を選ぶ/).setInputFiles(PHOTO)
    await expect(page.getByRole('button', { name: `写真 ${n} を外す` })).toBeVisible({ timeout: 30_000 })
  }
  await pressAndAgree(page.getByRole('button', { name: '公開する' }))
  await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
}

test('写真を送った直後に閉じても、必ず閉じる', async ({ page }) => {
  // 以前は、履歴が戻る瞬間と重なると25回に1回ほど閉じなかった。1回では見つからないので、続けて試す
  // iPhone のブラウザでは1回に1秒あまりかかり、ふだんの制限（30秒）では40回が終わらない
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await loginAsAdminRole(page)
  await publishPost(page, '写真をすぐ閉じる', 3)
  const viewer = page.getByRole('dialog', { name: '写真' })
  for (let n = 0; n < 40; n++) {
    await page.getByRole('link', { name: '写真 1 を開く' }).click()
    await expect(viewer).toBeVisible()
    for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
  }
})

// 「動きを減らす」設定の端末と、画面をなめらかにつなぐ機能の無いブラウザでは、別の道を通る。どちらでも同じように使えること
for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`動きの設定: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } })

    test('写真を押すと大きく開き、送って、閉じられる', async ({ page, isMobile }) => {
      await loginAsAdminRole(page)
      await publishPost(page, '写真を大きく見る', 3)
      const viewer = page.getByRole('dialog', { name: '写真' })
      const first = page.getByRole('link', { name: '写真 1 を開く' })
      // 1枚目を画面の下の端に置く（スマホでは、3枚目は画面の外になる）
      await first.evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 4, behavior: 'instant' }))
      await first.click()
      await expect(viewer).toBeVisible()
      await expect(viewer.getByText('1 / 3')).toBeVisible()
      await expect(viewer.getByRole('img', { name: '写真 1' })).toBeInViewport()

      await page.keyboard.press('ArrowRight')
      await expect(viewer.getByText('2 / 3')).toBeVisible()
      await expect(viewer.getByRole('img', { name: '写真 2' })).toBeInViewport()
      // 続けて押した分だけ進む。端より先へは進まない
      await page.keyboard.press('ArrowLeft')
      await expect(viewer.getByText('1 / 3')).toBeVisible()
      for (let n = 0; n < 4; n++) await page.keyboard.press('ArrowRight')
      await expect(viewer.getByText('3 / 3')).toBeVisible()
      await expect(viewer.getByRole('img', { name: '写真 3' })).toBeInViewport()
      if (!isMobile) {
        // ボタンで端まで送っても、そのあと矢印キーが使える
        await page.keyboard.press('ArrowLeft')
        await expect(viewer.getByText('2 / 3')).toBeVisible()
        await viewer.getByRole('button', { name: '次の写真' }).click()
        await expect(viewer.getByText('3 / 3')).toBeVisible()
        await page.keyboard.press('ArrowLeft')
        await expect(viewer.getByText('2 / 3')).toBeVisible()
        await page.keyboard.press('ArrowRight')
        await expect(viewer.getByText('3 / 3')).toBeVisible()
      }

      // 閉じると、いま見ていた写真に戻る
      await page.keyboard.press('Escape')
      await expect(viewer).toHaveCount(0)
      await expect(page.getByRole('link', { name: '写真 3 を開く' })).toBeFocused()
      await expect(page.getByRole('link', { name: '写真 3 を開く' })).toBeInViewport()

      // もう一度開いて、ボタンでも、端末の「戻る」でも閉じられる。どちらもページは戻らない
      const postUrl = page.url()
      await page.getByRole('link', { name: '写真 2 を開く' }).click()
      await expect(viewer.getByText('2 / 3')).toBeVisible()
      await viewer.getByRole('button', { name: '閉じる' }).dblclick({ noWaitAfter: true })
      await expect(viewer).toHaveCount(0)
      expect(page.url()).toBe(postUrl)
      await page.getByRole('link', { name: '写真 1 を開く' }).click()
      await expect(viewer).toBeVisible()
      await page.goBack()
      await expect(viewer).toHaveCount(0)
      expect(page.url()).toBe(postUrl)
    })

    test('メニューを押すと、着く前に印が動き、着いたら本文が出る', async ({ browser }) => {
      const member = await newPageAs(browser, 'member')
      await member.emulateMedia({ reducedMotion })
      await member.goto('/')
      // 行き先の応答を止めておき、待っている間の様子を見る
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      await member.route('**/users?_rsc=*', async (route) => {
        await held
        await route.continue()
      })
      const link = member.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'メンバー' })
      await link.click()
      await expect
        .poll(async () => {
          const [mark, target] = await Promise.all([member.locator('.nav-mark').boundingBox(), link.boundingBox()])
          return Math.round(Math.abs(mark!.x + mark!.width / 2 - (target!.x + target!.width / 2)))
        })
        .toBeLessThanOrEqual(1)
      expect(new URL(member.url()).pathname).toBe('/')
      // 着く前に、いまのページを押したら、印も戻る
      const home = member.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ホーム' })
      await home.click()
      await expect
        .poll(async () => {
          const [mark, target] = await Promise.all([member.locator('.nav-mark').boundingBox(), home.boundingBox()])
          return Math.round(Math.abs(mark!.x + mark!.width / 2 - (target!.x + target!.width / 2)))
        })
        .toBeLessThanOrEqual(1)
      await link.click()
      release()
      await expect(member.getByRole('heading', { level: 1, name: /^メンバー/ })).toBeVisible()
      await expect(link).toHaveAttribute('aria-current', 'page')
    })
  })
}

test('出欠といいねは、押した瞬間に変わり、読み込み直しても残っている', async ({ page, browser }) => {
  const title = uniqueTitle('すぐに変わる')
  await loginAsAdminRole(page)
  await page.goto('/activity-schedules/new')
  await page.getByLabel('題名').fill(title)
  await page.getByLabel('日時').fill('2031-05-10T19:00')
  await page.getByRole('button', { name: '登録する' }).click()
  await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)

  const member = await newPageAs(browser, 'member')
  await member.goto(page.url())
  // 保存の応答を止めておく（画面が、応答を待たずに変わることを確かめる）
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await member.route('**/activity-schedules/*', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.continue()
  })
  const buttons = member.getByRole('group', { name: `${title}の出欠` })
  await buttons.getByRole('button', { name: '△ 未定' }).click()
  await expect(buttons.getByRole('button', { pressed: true })).toHaveText(/未定/)
  const attendance = member.locator('table').filter({ hasText: '未回答' })
  await expect(attendance).toContainText('△ 未定（0）')
  release()
  await expect(attendance).toContainText('△ 未定（1）')
  await member.reload()
  await expect(buttons.getByRole('button', { pressed: true })).toHaveText(/未定/)

  await publishPost(page, 'すぐに変わる報告')
  await member.goto(page.url())
  const like = member.getByRole('button', { name: /いいね/ })
  await expect(like).toHaveAttribute('aria-pressed', 'false')
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', 'true')
  // 印は、返事を待たずに変わる。保存している間はボタンが aria-disabled になるので、戻るまで待つ
  await expect(like).toHaveAttribute('aria-disabled', 'false')

  // 圏外で押したら、元に戻して知らせる。エラー画面に変わらず、書きかけのコメントも残る
  await member.getByLabel('コメント', { exact: false }).first().fill('書きかけの文章')
  await member.context().setOffline(true)
  await like.click({ noWaitAfter: true })
  await expect(askBox(member)).toContainText('保存できませんでした')
  await askBox(member).getByRole('button', { name: '閉じる' }).click()
  await expect(like).toHaveAttribute('aria-pressed', 'true')
  await expect(member.getByLabel('コメント', { exact: false }).first()).toHaveValue('書きかけの文章')
  await member.context().setOffline(false)

  // 選んであるものを表示しただけでは、動かない（動くのは、操作への返事のときだけ。題名の帯の音の波は別）
  // 新しい画面で開く。読み込み直すと、リンク先を前もって読む通信の「終わり」がまれに届かず、networkidle が来ない
  const fresh = await member.context().newPage()
  await fresh.addInitScript(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    for (const type of ['animationstart', 'transitionstart']) window.addEventListener(type, (event) => seen.push(`${type} ${(event.target as Element).className}`), true)
  })
  await fresh.goto(member.url())
  await expect(fresh.getByRole('button', { name: /いいね/ })).toHaveAttribute('aria-pressed', 'true')
  await fresh.waitForLoadState('networkidle')
  expect(await fresh.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([])
  await fresh.goto('/schedule?month=2031-05')
  const answers = fresh.getByRole('group', { name: `${title}の出欠` })
  await expect(answers.getByRole('button', { pressed: true })).toHaveText(/未定/)
  // 答えたものの下に、色の印が出ている
  expect(await answers.evaluate((group) => getComputedStyle(group, '::before').opacity)).toBe('1')
  await fresh.waitForLoadState('networkidle')
  expect(await fresh.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([])
})

/** 音の波の1行目の棒（幅に収まって、見せている棒）と、動いている棒の番号 */
function waveBars(page: Page): Promise<{ shown: string; moving: string }> {
  return page.locator('.header-wave').evaluate((wave) => {
    const bottom = wave.getBoundingClientRect().bottom
    const numbers = (test: (bar: Element) => boolean) => [...wave.children].flatMap((bar, index) => (test(bar) ? [index] : [])).join()
    return {
      shown: numbers((bar) => bar.getBoundingClientRect().top < bottom),
      moving: numbers((bar) => bar.getAnimations().some((animation) => animation.playState === 'running')),
    }
  })
}

test('題名の帯の音の波は動き続ける。「動きを減らす」設定では、止まったまま出る', async ({ page }) => {
  await loginAsAdminRole(page)
  const bars = page.locator('.header-wave i')
  const heights = () => bars.evaluateAll((all) => all.slice(0, 10).map((bar) => bar.getBoundingClientRect().height))
  await expect.poll(() => bars.first().evaluate((bar) => bar.getAnimations().length)).toBe(1)
  // 動きが一巡したあとも、続いている
  await bars.first().evaluate((bar) => bar.getAnimations().forEach((animation) => (animation.currentTime = 60_000)))
  const before = await heights()
  await expect.poll(async () => (await heights()).every((height, index) => Math.abs(height - before[index]) > 0.5)).toBe(true)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => bars.evaluateAll((all) => all.flatMap((bar) => bar.getAnimations()).length)).toBe(0)
  expect(Math.min(...(await heights()))).toBeGreaterThan(5)

  // 設定を戻すと、また動き出す（二重には付かない）
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(async () => (await waveBars(page)).moving).toBe((await waveBars(page)).shown)
  expect(await bars.evaluateAll((all) => Math.max(...all.map((bar) => bar.getAnimations().length)))).toBe(1)
})

test('音の波は、見えている棒だけを動かす。幅に入らない棒も、画面の外へ出た波も止めておく', async ({ page }) => {
  await loginAsAdminRole(page)
  await page.goto('/guide')
  const moving = async () => (await waveBars(page)).moving
  // 広い幅で動き始めた棒も、狭めて入らなくなったら止める
  await expect.poll(moving).toBe((await waveBars(page)).shown)
  await page.setViewportSize({ width: 390, height: 700 })
  const { shown } = await waveBars(page)
  expect(shown.split(',').length).toBeLessThan(await page.locator('.header-wave i').count())
  await expect.poll(moving).toBe(shown)

  // 下の端だけが見えている所では、縮んだ棒が画面の外へ出る。そこで止めると、縮んだまま戻らない
  await page.locator('.header-wave').evaluate((wave) => window.scrollBy(0, wave.getBoundingClientRect().bottom - 12))
  const clocks = () => page.locator('.header-wave').evaluate((wave, count) => [...wave.children].slice(0, count).flatMap((bar) => bar.getAnimations().map((animation) => Number(animation.currentTime))), shown.split(',').length)
  const before = await clocks()
  // どの棒も一巡する（いちばん遅い棒で2.4秒）。止まった棒があると、時計が進まない
  await expect.poll(async () => (await clocks()).every((time, index) => time - before[index] > 2400), { timeout: 10_000 }).toBe(true)
  expect(await moving()).toBe(shown)

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(moving).toBe('')
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect.poll(moving).toBe(shown)
})

test('画面の準備が終わる前に押した「いいね」と出欠も、取りこぼさない', async ({ page, browser }) => {
  const title = uniqueTitle('準備の前に押す')
  await loginAsAdminRole(page)
  await page.goto('/activity-schedules/new')
  await page.getByLabel('題名').fill(title)
  await page.getByLabel('日時').fill('2031-06-14T19:00')
  await page.getByRole('button', { name: '登録する' }).click()
  await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)
  const schedule = page.url()
  await publishPost(page, '準備の前に押す報告')

  const member = await newPageAs(browser, 'member')
  // 通信の遅い端末のように、画面を動かすプログラムを遅れて届ける
  await member.route('**/_next/static/chunks/**/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.continue()
  })

  await member.goto(schedule, { waitUntil: 'commit' })
  const buttons = member.getByRole('group', { name: `${title}の出欠` })
  await buttons.getByRole('button', { name: '○ 参加' }).click()
  await expect(member.locator('table').filter({ hasText: '未回答' })).toContainText('○ 参加（1）', { timeout: 15_000 })

  await member.goto(page.url(), { waitUntil: 'commit' })
  const like = member.getByRole('button', { name: /いいね/ })
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
})

test('画面の準備が終わる前に「削除」を押しても、確認の窓が出る。キャンセルすれば消えない', async ({ page }) => {
  await loginAsAdminRole(page)
  await page.goto('/activity-schedules/new')
  await page.getByLabel('題名').fill(uniqueTitle('準備の前に消す'))
  await page.getByLabel('日時').fill('2031-06-14T19:00')
  await page.getByRole('button', { name: '登録する' }).click()
  await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)

  await page.route('**/_next/static/chunks/**/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.continue()
  })
  await page.goto(page.url(), { waitUntil: 'commit' })
  const remove = page.getByRole('button', { name: 'この予定を削除' })
  await remove.click()
  await askBox(page).getByRole('button', { name: 'キャンセル' }).click()
  await expect(askBox(page)).toHaveCount(0)
  // 押した分がためてあれば、準備ができたときに送られる。操作は押した順に送られるので、あとから押した出欠が済むまで待って確かめる
  await page.getByRole('main').getByRole('button', { name: '○ 参加' }).first().click()
  await expect(page.locator('table').filter({ hasText: '未回答' })).toContainText('○ 参加（1）', { timeout: 15_000 })

  // 窓を開いている間に準備が終わっても、窓は閉じない
  await page.goto(page.url(), { waitUntil: 'commit' })
  await remove.click()
  await expect(page.getByText('読み込みが終わっていないので')).toHaveCount(0)
  await askBox(page).getByRole('button', { name: '削除する' }).click()
  await page.waitForURL('/activity-schedules')
})
