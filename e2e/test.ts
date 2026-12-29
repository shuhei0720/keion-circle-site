import { test as base } from '@playwright/test'

/**
 * E2E の test。テストの中で開いた別の人の画面（browser.newContext・newPageAs）を、終わったら全部閉じる。
 * 閉じ忘れた画面は、同じブラウザで流れるあとのテストの間も裏で動き続ける
 */
export const test = base.extend<{ closeOthers: void }>({
  closeOthers: [
    async ({ browser }, use, testInfo) => {
      const before = new Set(browser.contexts())
      await use()
      // 理由を付けないと、時間切れで落ちたときに「画面が閉じられた」という別の失敗に見える
      const reason = testInfo.status === 'timedOut' ? `Test timeout of ${testInfo.timeout}ms exceeded.` : 'Test ended.'
      await Promise.all(browser.contexts().filter((context) => !before.has(context)).map((context) => context.close({ reason })))
    },
    { auto: true },
  ],
})
