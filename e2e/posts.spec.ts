import { expect, test } from '@playwright/test'
import { acceptDialogs, cutActions, loginAsAdminRole, newPageAs, uniqueTitle } from './helpers'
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
    // 送ったあとは、入力欄が空に戻る（続けて書ける）
    await expect(member.getByLabel('コメントを書く')).toHaveValue('')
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
    await page.getByRole('button', { name: 'この報告を削除' }).click()
    await page.waitForURL('/posts')
    expect((await page.goto(postUrl))?.status()).toBe(404)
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
    acceptDialogs(page)
    const title = uniqueTitle('通信が切れる')
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('本文').fill('長い本文')
    await cutActions(page, '**/posts/new')
    await page.getByRole('button', { name: '公開する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '通信が切れて' })).toBeVisible()
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await expect(page.getByLabel('本文')).toHaveValue('長い本文')
    await page.unroute('**/posts/new')
    await page.getByRole('button', { name: '公開する' }).click()
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)

    // 結果を返さないボタン（削除など）も同じ。書きかけのコメントも残る
    await page.getByLabel('コメント').fill('書きかけ')
    await cutActions(page, '**/posts/c*')
    const notice = page.waitForEvent('dialog', (dialog) => dialog.type() === 'alert')
    await page.getByRole('button', { name: 'この報告を削除' }).click()
    expect((await notice).message()).toContain('通信が切れて')
    await expect(page.getByLabel('コメント')).toHaveValue('書きかけ')
    await page.unroute('**/posts/c*')
    await page.getByRole('button', { name: 'この報告を削除' }).click()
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
    await page.getByRole('button', { name: '公開する' }).click()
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
    await page.getByRole('button', { name: '公開する' }).click()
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
