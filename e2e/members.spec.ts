import { expect, test } from '@playwright/test'
import { loginAs, loginAsMember, loginAsSiteAdmin } from './helpers'
import { E2E_USERS } from './users'

test.describe('マイページ', () => {
  test('名前・楽器・自己紹介を変えると、プロフィールに反映される', async ({ page }) => {
    await loginAs(page, 'profile')
    await page.goto('/profile')
    await page.getByLabel('自己紹介').fill('ベースを始めて3年です。\n好きなバンドは https://example.com/band です。')
    await page.getByRole('checkbox', { name: 'ベース', exact: true }).check()
    await page.getByRole('checkbox', { name: 'ドラム', exact: true }).check()
    await page.getByRole('button', { name: '保存する' }).click()
    await expect(page.getByRole('status').filter({ hasText: '保存しました' })).toBeVisible()

    await page.getByRole('link', { name: /ほかのメンバーからの見え方/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: E2E_USERS.profile.name })).toBeVisible()
    await expect(page.getByRole('row', { name: /楽器/ })).toContainText('ベース、ドラム')
    await expect(page.getByText('ベースを始めて3年です。')).toBeVisible()
    await expect(page.getByRole('link', { name: 'https://example.com/band' })).toBeVisible()

    // 名簿にも出る
    await page.goto('/users')
    await expect(page.getByRole('row').filter({ hasText: E2E_USERS.profile.name })).toContainText('ベース、ドラム')
  })

  test('名前を空にすると保存できない', async ({ page }) => {
    await loginAsMember(page)
    await page.goto('/profile')
    const name = page.getByLabel(/^名前/)
    await expect(name).toHaveValue(E2E_USERS.member.name)
    // ブラウザの必須チェックを通り抜けた場合（空白だけ）でも、サーバーが断る
    await name.fill('   ')
    await page.getByRole('button', { name: '保存する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '名前を入力してください' })).toBeVisible()
    await page.reload()
    await expect(page.getByLabel(/^名前/)).toHaveValue(E2E_USERS.member.name)
  })
})

test.describe('ユーザー管理（サイト管理者）', () => {
  test('役割とお知らせメールの設定を変えられる', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.goto('/users/manage')
    const row = page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })
    const role = row.getByLabel('役割:')
    await expect(role).toHaveValue('member')

    await role.selectOption('admin')
    await row.getByRole('button', { name: '変更', exact: true }).click()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByLabel('役割:')).toHaveValue('admin')
    await page.reload()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByLabel('役割:')).toHaveValue('admin')

    // 元に戻す
    const again = page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })
    await again.getByLabel('役割:').selectOption('member')
    await again.getByRole('button', { name: '変更', exact: true }).click()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByLabel('役割:')).toHaveValue('member')

    // お知らせメール: 送らない → 送る → 送らない
    await expect(again).toContainText('お知らせメール: 送らない')
    await again.getByRole('button', { name: '送るようにする' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })).toContainText('お知らせメール: 送る')
    await page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByRole('button', { name: '止める' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })).toContainText('お知らせメール: 送らない')
  })

  test('自分自身の役割の変更と削除は、操作が出ない', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.goto('/users/manage')
    const self = page.getByRole('listitem').filter({ hasText: E2E_USERS.siteAdmin.email })
    await expect(self).toContainText('（あなた）')
    await expect(self.getByLabel('役割:')).toHaveCount(0)
    await expect(self.getByRole('button', { name: 'このユーザーを削除' })).toHaveCount(0)
  })
})
