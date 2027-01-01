// 「日程を決める」画面の、スタジオの空き。予約サイトは代役（scripts/lib/dev-studios.js）で、店ごとの空きはそこに書いてある。
import { expect, type Page } from '@playwright/test'
import { addDays, dayKey, instantToWallClock, parseWallClock } from '@/lib/wallclock'
import { STUDIOS } from '@/features/studios/studio-list'
import { withDatabase } from './database'
import { askBox, booking, cutActions, loginAsNewMember, pressAndAgree, uniqueTitle, waitReady } from './helpers'
import { test } from './test'

/** 自分の日程調整を作り、「日程を決める」画面の URL を返す。候補は、10日後の 13:00〜17:00 と、17日後の 19:00（終わりは無し） */
async function pollToDecide(page: Page, title: string): Promise<string> {
  const me = await loginAsNewMember(page)
  const at = (days: number, time: string) => parseWallClock(`${dayKey(addDays(instantToWallClock(new Date()), days))}T${time}`)!
  const { id } = await withDatabase((prisma) =>
    prisma.poll.create({
      data: { title, kind: 'activity', user: { connect: { email: me.email } }, options: { create: [{ startsAt: at(10, '13:00'), endsAt: at(10, '17:00') }, { startsAt: at(17, '19:00') }] } },
      select: { id: true },
    }),
  )
  return `/polls/${id}/decide`
}

/** いつもの店から外しておく */
const forget = (name: string) => withDatabase((prisma) => prisma.usualStudio.deleteMany({ where: { id: STUDIOS.find((studio) => studio.name === name)!.id } }))

const usual = (page: Page, name: string) => page.getByRole('list', { name: 'いつもの店' }).getByRole('listitem', { name })
/** 店を場所に入れる。画面の準備の前に押しても、何も起きない */
const choose = async (page: Page, name: string) => {
  const button = usual(page, name).getByRole('button', { name: 'ここにする' })
  await waitReady(button)
  await button.click()
}
const found = (page: Page, name: string) => page.getByRole('list', { name: '探した店' }).getByRole('listitem', { name })
const times = (page: Page, name: string) => usual(page, name).getByRole('list', { name: '近い時間の空き' }).getByRole('listitem')

test.describe('スタジオの空き', () => {
  test('選んだ日時の空きが、いつもの店に出る。日時を選び直すと変わり、「ここにする」で場所に入る', async ({ page }) => {
    await page.goto(await pollToDecide(page, uniqueTitle('スタジオの空き')))
    await expect(page.getByText(/13:00〜17:00 の空き$/)).toBeVisible()
    await expect(usual(page, 'ベースオントップ アメ村店').getByText('空き', { exact: true })).toBeVisible()
    await expect(usual(page, 'ベースオントップ 心斎橋店').getByText('15:00まで', { exact: true })).toBeVisible()
    await expect(times(page, 'ベースオントップ 心斎橋店')).toHaveText(['11:00〜15:00○', '13:00〜17:00×', 'あとの時間×'])
    await expect(usual(page, 'ベースオントップ 心斎橋店').getByText('13:00に始まる部屋は、15:00までしか使えません。')).toBeVisible()
    await expect(times(page, 'スタジオ246 JUSO')).toHaveText(['前の時間×', '13:00〜17:00×', '18:00〜22:00○'])
    await expect(usual(page, 'スタジオ246 JUSO').getByText('短い空き: 9:00〜12:00、14:00〜15:00')).toBeVisible()

    await page.getByRole('radio', { name: /19:00/ }).check()
    await expect(page.getByText(/19:00 の空き$/)).toBeVisible()
    await expect(times(page, 'スタジオ246 JUSO')).toHaveText(['18:00〜20:00○', '19:00〜21:00○', '20:00〜22:00○'])
    await expect(usual(page, 'スタジオ246 JUSO').getByText('空き', { exact: true })).toBeVisible()

    await choose(page, 'スタジオ246 JUSO')
    await expect(page.getByLabel('場所', { exact: true })).toHaveValue('スタジオ246 JUSO')
    await expect(usual(page, 'スタジオ246 JUSO').getByRole('button', { name: 'ここにした' })).toHaveAttribute('aria-pressed', 'true')
    await expect(usual(page, 'ベースオントップ アメ村店').getByRole('button', { name: 'ここにする' })).toBeVisible()

    await booking(page).getByRole('radio', { name: '済み' }).check()
    await pressAndAgree(page.getByRole('button', { name: 'この日程に決める' }))
    await page.waitForURL(/\/activity-schedules\//)
    await expect(page.getByRole('main').getByText('スタジオ246 JUSO').first()).toBeVisible()
    // 予約が済んでいれば、準備は残らない
    await expect(page.locator('#tasks').getByRole('listitem')).toHaveCount(0)
  })

  test('スタジオの予約がこれからなら、決めた人の「やること」に残り、済みにすると消える。選ばないと決められない', async ({ page }) => {
    const title = uniqueTitle('予約はこれから')
    await page.goto(await pollToDecide(page, title))
    // 場所を入れるまでは、出ない
    await expect(page.getByLabel('場所', { exact: true })).toHaveValue('')
    await expect(booking(page)).toBeHidden()
    await choose(page, 'スタジオ246 JUSO')
    await expect(booking(page)).toBeVisible()
    await expect(booking(page).getByRole('radio', { checked: true })).toHaveCount(0)

    // ライブを選ぶか、場所を消すと、出ない
    await page.getByRole('radio', { name: 'ライブ' }).check()
    await expect(booking(page)).toBeHidden()
    await page.getByRole('radio', { name: '練習' }).check()
    await expect(booking(page)).toBeVisible()
    await page.getByLabel('場所', { exact: true }).fill(' ')
    await expect(booking(page)).toBeHidden()
    await choose(page, 'スタジオ246 JUSO')

    // 選ばずに押しても、決まらない。ブラウザの確かめを通り抜けても、サーバーが断る
    const decide = page.getByRole('button', { name: 'この日程に決める' })
    await decide.click()
    expect(await booking(page).getByRole('radio').first().evaluate((radio: HTMLInputElement) => radio.validity.valueMissing)).toBe(true)
    // 選んでいないうちは、確かめの窓も出さない（「決める」と答えさせてから断らない）
    await expect(askBox(page)).toHaveCount(0)
    await booking(page).getByRole('radio').evaluateAll((radios: HTMLInputElement[]) => radios.forEach((radio) => (radio.required = false)))
    await pressAndAgree(decide)
    await expect(page.getByRole('alert').filter({ hasText: 'スタジオの予約が「これから」か「済み」かを選んでください' })).toBeVisible()

    await booking(page).getByRole('radio', { name: 'これから' }).check()
    await pressAndAgree(decide)
    await page.waitForURL(/\/activity-schedules\//)
    const url = new URL(page.url()).pathname
    const task = page.locator('#tasks').getByRole('listitem').filter({ hasText: 'スタジオの予約' })
    await expect(task).toContainText(/担当: (?!未定)/)

    await page.goto('/')
    const todo = page.getByRole('listitem').filter({ hasText: title }).filter({ hasText: 'スタジオの予約' })
    await todo.getByRole('link').click()
    await page.waitForURL(`${url}#tasks`)
    await page.getByRole('button', { name: '「スタジオの予約」を済みにする' }).click()
    await expect(page.getByRole('button', { name: '「スタジオの予約」を済みにする' })).toHaveCount(0)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(todo).toHaveCount(0)
  })

  test('場所を決めない練習と、場所の決まったライブでは、スタジオの予約を選ばなくても決まる', async ({ page }) => {
    await page.goto(await pollToDecide(page, uniqueTitle('場所はあとで')))
    // 「これから」を選んだあとに隠れたときは、選んだものを使わない
    await choose(page, 'スタジオ246 JUSO')
    await booking(page).getByRole('radio', { name: 'これから' }).check()
    await page.getByLabel('場所', { exact: true }).fill('')
    await expect(booking(page)).toBeHidden()
    await pressAndAgree(page.getByRole('button', { name: 'この日程に決める' }))
    await page.waitForURL(/\/activity-schedules\//)
    await expect(page.locator('#tasks').getByRole('listitem')).toHaveCount(0)

    // 一度出て、選ばないうちに隠れたときも決められる
    await page.context().clearCookies()
    await page.goto(await pollToDecide(page, uniqueTitle('会場の決まったライブ')))
    await choose(page, 'スタジオ246 JUSO')
    await expect(booking(page)).toBeVisible()
    await page.getByRole('radio', { name: 'ライブ' }).check()
    await expect(booking(page)).toBeHidden()
    await pressAndAgree(page.getByRole('button', { name: 'この日程に決める' }))
    await page.waitForURL(/\/events\//)
    await expect(page.locator('#tasks').getByRole('listitem')).toHaveCount(0)
  })

  test('画面の準備ができる前でも、場所を打つとスタジオの予約が出て、選んで決められる', async ({ page, browser }) => {
    const url = await pollToDecide(page, uniqueTitle('準備の前の予約'))
    const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
    const early = await context.newPage()
    await early.goto(url)
    await expect(booking(early)).toBeHidden()
    await early.getByLabel('場所', { exact: true }).fill('スタジオ梅田')
    await expect(booking(early)).toBeVisible()
    await early.getByRole('radio', { name: 'ライブ' }).check()
    await expect(booking(early)).toBeHidden()
    await early.getByRole('radio', { name: '練習' }).check()
    await booking(early).getByRole('radio', { name: 'これから' }).check()
    await pressAndAgree(early.getByRole('button', { name: 'この日程に決める' }))
    await early.waitForURL(/\/activity-schedules\//)
    await expect(early.locator('#tasks').getByRole('listitem').filter({ hasText: 'スタジオの予約' })).toContainText(/担当: (?!未定)/)
    await context.close()
  })

  test('電話と予約ページが付く。空きを読めない店・受付前の店でも使える。ライブを選ぶと、空きは出ない', async ({ page }) => {
    await page.goto(await pollToDecide(page, uniqueTitle('予約先')))
    const juso = usual(page, 'スタジオ246 JUSO')
    await expect(juso.getByRole('link', { name: /電話する/ })).toHaveAttribute('href', 'tel:0663050246')
    await expect(juso.getByRole('link', { name: /予約ページ/ })).toHaveAttribute('href', /^https:\/\/www\.studio246\.net\/reserve\/\?si=11&ymd=\d{4}-\d{2}-\d{2}$/)

    // 画面の準備が終わる前に打った分は消えるので、店が出るまで打ち直す
    const search = page.getByLabel('ほかの店を探す')
    await expect(async () => {
      await search.fill('天王寺')
      await expect(found(page, 'ベースオントップ 天王寺店')).toBeVisible({ timeout: 1000 })
    }).toPass()
    const refused = found(page, 'ベースオントップ 天王寺店')
    await expect(refused.getByText('空きを読めませんでした。電話か予約ページで確かめてください。')).toBeVisible()
    await expect(refused.getByRole('link', { name: /予約ページ/ })).toHaveAttribute('href', 'https://studi-ol.com/shop/675')
    await expect(refused.getByText('天王寺駅から3分')).toBeVisible()

    await search.fill('難波')
    await expect(found(page, 'ベースオントップ なんば店').getByText('受付前か満室')).toBeVisible()
    await search.fill('存在しない駅')
    await expect(page.getByText('見つかりません。場所の欄に、店の名前を書いてください。')).toBeVisible()

    await page.getByRole('radio', { name: 'ライブ' }).check()
    await expect(search).toBeHidden()
    await page.getByRole('radio', { name: '練習' }).check()
    await expect(juso).toBeVisible()
  })

  test('探した店に「次からも上に出す」の印を付けると、次からいつもの店に出る。届かなければ、印は付かずに知らせる', async ({ page }, { project }) => {
    // サイトに1つの一覧なので、同時に流れるブラウザごとに、別の店を使う
    const shops = ['グリーンスタジオ', '四ツ橋LMスタジオ', 'Studio MAX アメ村', 'スタジオパズル']
    const name = shops[['chromium', 'Mobile Chrome', 'firefox', 'webkit', 'Mobile Safari'].indexOf(project.name) % shops.length] ?? shops[0]
    const url = await pollToDecide(page, uniqueTitle('いつもの店'))
    // 前の回が途中で落ちて、印が残っていることがある
    await forget(name)
    const openWithSearch = async () => {
      await page.goto(url)
      await expect(async () => {
        await page.getByLabel('ほかの店を探す').fill(name)
        await expect(found(page, name)).toBeVisible({ timeout: 1000 })
      }).toPass()
      return found(page, name).getByRole('checkbox', { name: '次からも上に出す' })
    }
    let pin = await openWithSearch()
    await expect(found(page, name).getByText('空き', { exact: true })).toBeVisible()

    await cutActions(page, url)
    await pin.click()
    await expect(askBox(page)).toBeVisible()
    await askBox(page).getByRole('button').first().click()
    await expect(pin).not.toBeChecked()
    await page.unroute(url)

    await pin.click()
    await expect(pin).toBeChecked()
    await expect(pin).toBeEnabled()
    // 押した所が動かないように、開いている間は並びを変えない
    await expect(usual(page, name)).toHaveCount(0)
    // ライブにすると消える。練習に戻しても、付けた印と探した言葉は残る
    await page.getByRole('radio', { name: 'ライブ' }).check()
    await expect(page.getByLabel('ほかの店を探す')).toHaveCount(0)
    await page.getByRole('radio', { name: '練習' }).check()
    await expect(pin).toBeChecked()

    pin = await openWithSearch()
    await expect(usual(page, name)).toBeVisible()
    await expect(pin).toBeChecked()
    await pin.click()
    await expect(pin).not.toBeChecked()
    await expect(pin).toBeEnabled()
    await page.goto(url)
    await expect(usual(page, 'スタジオ246 JUSO')).toBeVisible()
    await expect(usual(page, name)).toHaveCount(0)
  })

  test('遅い回線で、画面の準備が終わる前に選んだ日時の空きが出る', async ({ page }) => {
    const url = await pollToDecide(page, uniqueTitle('遅い回線'))
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/_next/static/**/*.js*', async (route) => {
      await held
      await route.continue()
    })
    await page.goto(url, { waitUntil: 'commit' })
    await page.getByRole('radio', { name: /19:00/ }).check()
    release()
    await expect(page.getByText(/19:00 の空き$/)).toBeVisible()
    await expect(usual(page, 'スタジオ246 JUSO').getByText('空き', { exact: true })).toBeVisible()
    await expect(page.getByRole('radio', { name: /19:00/ })).toBeChecked()
  })
})
