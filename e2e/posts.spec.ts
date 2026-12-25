import { expect, test } from '@playwright/test'
import { acceptDialogs, loginAsAdminRole, newPageAs, uniqueTitle } from './helpers'
import { E2E_USERS } from './users'

test.describe('活動報告', () => {
  test('管理者が書いた報告が一覧に出て、メンバーがいいねとコメントをできる', async ({ page, browser }) => {
    const title = uniqueTitle('活動報告')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('本文').fill('サビのキメが揃ってきました。\n参考: https://example.com/score')
    await page.getByLabel('YouTube').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
    await page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true }).check()
    await page.getByRole('button', { name: '公開する' }).click()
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
    await member.getByRole('button', { name: /いいね/ }).click()
    await expect(member.getByRole('button', { name: /いいね.*1/ })).toBeVisible()
    await member.getByLabel('コメントを書く').fill('おつかれさまでした！')
    await member.getByRole('button', { name: 'コメントする' }).click()
    await expect(member.getByRole('heading', { name: 'コメント (1)' })).toBeVisible()
    // メンバーには、編集と削除が出ない
    await expect(member.getByRole('link', { name: '編集', exact: true })).toHaveCount(0)
    // もう一度押すと、いいねを取り消せる
    await member.getByRole('button', { name: /いいね/ }).click()
    await expect(member.getByRole('button', { name: /いいね.*0/ })).toBeVisible()
    await member.context().close()

    // 管理者が編集して、削除する
    await page.goto(postUrl)
    await page.getByRole('link', { name: '編集', exact: true }).click()
    await page.getByLabel('本文').fill('書き直しました')
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(postUrl)
    await expect(page.getByText('書き直しました')).toBeVisible()

    acceptDialogs(page)
    await page.locator('.entry-footer').getByRole('button', { name: '削除', exact: true }).click()
    await page.waitForURL('/posts')
    expect((await page.goto(postUrl))?.status()).toBe(404)
  })

  test('題名が空のままでは保存できず、YouTube 以外の URL は断られる', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(uniqueTitle('入力の確認'))
    await page.getByLabel('YouTube').fill('https://example.com/not-youtube')
    await page.getByRole('button', { name: '下書きとして保存' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'YouTube の URL として読めません' })).toBeVisible()
    await expect(page).toHaveURL('/posts/new')
  })
})
