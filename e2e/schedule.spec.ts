import { expect, type Locator, type Page } from '@playwright/test'
import { instantToWallClock } from '@/lib/wallclock'
import { deleteByTitle, withDatabase } from './database'
import { clearButton, clearTime, copiedText, expectBelowMenu, holdScripts, loginAsAdminRole, loginAsNewMember, loginWith, newPageAs, pressAndAgree, pressByKey, slowActions, tapAt, uniqueTitle, waitReady } from './helpers'
import { createTempMember } from './temp-users'
import { test } from './test'
import { E2E_PASSWORD, E2E_USERS } from './users'

/** 管理者として予定を登録し、個別ページまで進む */
async function createActivity(page: Page, title: string, date: string, kind: 'activity-schedules' | 'events' = 'activity-schedules'): Promise<string> {
  await page.goto(`/${kind}/new`)
  await page.getByLabel('題名').fill(title)
  await page.getByLabel('日時').fill(date)
  await page.getByLabel('場所', { exact: true }).fill('スタジオ難波')
  await page.getByLabel('内容').fill('集合は10分前です')
  await page.getByRole('button', { name: '登録する' }).click()
  await page.waitForURL(new RegExp(`/${kind}/c[a-z0-9]{20,}$`))
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  return page.url()
}

test.describe('練習とライブの一覧', () => {
  test('練習のページには練習だけ、ライブのページにはライブだけが並ぶ。ライブには、演奏する曲と担当が出る', async ({ page, browser }) => {
    const title = uniqueTitle('分ける')
    const song = (name: string, ...players: string[]) => ({ title: name, sheetUrl: '', youtubeUrl: '', parts: players.map((player, i) => ({ instrument: ['vocal', 'bass'][i], player })) })
    const songs = JSON.stringify([song('朝の歌', 'さくら', ''), song('夜の歌')])
    await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.siteAdmin.email }, select: { id: true } })
      await prisma.activitySchedule.create({ data: { title: `${title} 練習`, date: new Date('2031-05-20T19:00:00Z'), userId } })
      await prisma.event.createMany({
        data: [
          { title: `${title} 次のライブ`, date: new Date('2031-05-25T18:00:00Z'), locationName: '見本のライブハウス', songs, userId },
          { title: `${title} 日時の無いライブ`, date: null, songs, userId },
          // 終わったライブの一覧の、いちばん上に出るように、日本時刻の昨日にする
          { title: `${title} 前のライブ`, date: new Date(Date.now() + 9 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000), songs, userId },
        ],
      })
    })
    await loginAsAdminRole(page)
    const menu = page.getByRole('navigation', { name: 'メニュー' })
    const row = (name: string) => page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('link', { name: `${title} ${name}` }) })

    await menu.getByRole('link', { name: '練習', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: '練習' })).toBeVisible()
    await expect(menu.getByRole('link', { name: '練習', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(row('練習')).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: '練習を登録する' })).toBeVisible()
    await expect(page.getByRole('main')).not.toContainText(`${title} 次のライブ`)

    await menu.getByRole('link', { name: 'ライブ', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'ライブ' })).toBeVisible()
    await expect(page.getByRole('main')).not.toContainText(`${title} 練習`)
    for (const name of ['ライブを登録する', '曲の投票を作る']) await expect(page.getByRole('main').getByRole('link', { name })).toBeVisible()
    await expect(row('日時の無いライブ')).toContainText('演奏する曲（2曲）')
    // これからのライブでは、決まっていない担当も分かる
    await expect(row('次のライブ')).toContainText('演奏する曲（2曲）')
    await expect(row('次のライブ')).toContainText('📍 見本のライブハウス')
    await expect(row('次のライブ').getByRole('img', { name: '場所' })).toBeVisible()
    await expect(row('次のライブ')).toContainText('🎤 さくら')
    await expect(row('次のライブ')).toContainText('さくら 未定')
    // 専用の絵がある楽器は、絵文字と同じ大きさの絵で出る
    // 一覧は下から出てくる。2つを別々に測ると、動いた分だけずれる
    const [bass, vocal] = await row('次のライブ').evaluate((item) => ['ベース', 'ボーカル'].map((name) => item.querySelector(`[role="img"][aria-label="${name}"]`)!.getBoundingClientRect().toJSON() as DOMRect))
    expect(Math.abs(bass.width - vocal.width)).toBeLessThan(4)
    expect(bass.width).toBeGreaterThan(12)
    expect(Math.abs(bass.y + bass.height / 2 - vocal.y - vocal.height / 2)).toBeLessThan(4)
    await expect(row('次のライブ')).toContainText('担当: 未定')
    // 終わったライブでは、決まらなかった担当は出さない
    await expect(row('前のライブ')).toContainText('演奏した曲（2曲）')
    await expect(row('前のライブ')).toContainText('🎤 さくら')
    await expect(row('前のライブ')).not.toContainText('未定')
    await expect(row('前のライブ').getByRole('link', { name: '報告を書く' })).toBeVisible()

    // URL に余分な値が付いていても、ライブのページのまま（リンクを開いたアプリが付け足すことがある）
    await page.goto('/events?kind=activity&ref=x')
    await expect(page.getByRole('heading', { level: 1, name: 'ライブ' })).toBeVisible()
    await expect(row('次のライブ')).toBeVisible()
    await expect(page.getByRole('main')).not.toContainText(`${title} 練習`)

    // 月ごとの予定には、両方が並ぶ
    await page.goto('/schedule?month=2031-05')
    await expect(row('練習')).toBeVisible()
    await expect(row('次のライブ')).toBeVisible()
    await expect(row('前のライブ')).toHaveCount(0)
    await page.goto('/schedule?month=2031-04')
    await expect(page.getByRole('heading', { level: 1, name: '2031年4月の予定' })).toBeVisible()
    await expect(page.getByRole('main')).not.toContainText(title)

    // 登録と報告は、メンバーには出ない
    const member = await newPageAs(browser, 'member')
    await member.goto('/events')
    await expect(member.getByRole('link', { name: `${title} 前のライブ` })).toBeVisible()
    await expect(member.getByRole('main').getByRole('link', { name: '報告を書く' })).toHaveCount(0)
    await expect(member.getByRole('main').getByRole('link', { name: 'ライブを登録する' })).toHaveCount(0)
    await member.context().close()
    // 近い日の予定と日時の無い予定は、ほかの試しのホームにも出るので消す
    await withDatabase((prisma) => deleteByTitle(prisma, { startsWith: title }))
  })

  test('「終わった練習をすべて見る」を押すと、押した所に続きが出る。予定を開いて戻っても、見ていた所に戻る', async ({ page }) => {
    // 終わった練習は、はじめは10件まで出る
    const title = uniqueTitle('終わった練習')
    await withDatabase((prisma) => prisma.activitySchedule.createMany({ data: Array.from({ length: 11 }, (_, index) => ({ title: `${title} ${index}`, content: '', date: new Date(Date.UTC(2020, 0, 1 + index, 10)) })) }))
    await page.setViewportSize({ width: 390, height: 664 })
    await loginAsNewMember(page)
    await page.goto('/activity-schedules')
    const more = page.getByRole('link', { name: /^終わった練習をすべて見る/ })
    const heading = page.getByRole('heading', { name: '終わった練習', exact: true })
    await more.scrollIntoViewIfNeeded()
    await expect(heading).not.toBeInViewport()
    // 画面の準備の前に押すと、ふつうのリンクとして動き、ページの一番上から開く
    await waitReady(more)
    await more.click()
    await expect(page).toHaveURL('/activity-schedules?past=all')
    // 全部出たあとは、リンクは出ない。ページの一番上にも、見出しにも戻らない
    // （位置の数字は比べない。並べて流すと、ほかの試しの予定が上に割り込んで、ずれる）
    await expect(more).toHaveCount(0)
    await expect(heading).not.toBeInViewport()
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    const oldest = page.getByRole('link', { name: `${title} 0`, exact: true })
    await oldest.click()
    await expect(page.getByRole('heading', { level: 1, name: `${title} 0` })).toBeVisible()
    await page.goBack()
    await expect(oldest).toBeInViewport()
  })

  test('練習の一覧の下のほうから予定を開き、出欠を答えてから戻っても、見ていた所に戻る', async ({ page }) => {
    const title = uniqueTitle('答えて戻る')
    await withDatabase((prisma) => prisma.activitySchedule.createMany({ data: Array.from({ length: 40 }, (_, index) => ({ title: `${title} ${index}`, content: '', date: new Date(Date.UTC(2039, 0, 1 + index, 10)) })) }))
    await page.setViewportSize({ width: 1280, height: 720 })
    await loginAsNewMember(page)
    await page.goto('/activity-schedules')
    const last = page.getByRole('main').getByRole('link', { name: `${title} 39`, exact: true })
    await waitReady(last)
    await last.scrollIntoViewIfNeeded()
    const before = await page.evaluate(() => window.scrollY)
    await last.click()
    await expect(page.getByRole('heading', { level: 1, name: `${title} 39` })).toBeVisible()
    // 開いた予定のページは、一覧で見ていた所の近くまでは送れない（送れる長さだと、ブラウザが戻すだけで、行が画面に入ってしまう）
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(before)
    const attend = page.getByRole('main').getByRole('button', { name: /○/ }).first()
    await waitReady(attend)
    await attend.click()
    // 印は、押した瞬間に付く。保存が終わると、また押せるようになる
    await expect(page.getByRole('main').getByRole('button', { name: /○/, pressed: true })).toBeEnabled()
    await page.goBack()
    // 位置の数字は比べない。並べて流すと、ほかの試しの予定が上に割り込んで、ずれる
    await expect(last).toBeInViewport()
    await withDatabase((prisma) => deleteByTitle(prisma, { startsWith: title }))
  })

  test('月を選ばずに開くと、今月の練習とライブが出る。日付として扱えない月でも開ける', async ({ page }) => {
    const title = uniqueTitle('今月')
    // 日本時刻の今日
    const today = new Date(Date.now() + 9 * 60 * 60 * 1000)
    await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.siteAdmin.email }, select: { id: true } })
      await prisma.activitySchedule.create({ data: { title: `${title} 練習`, date: today, userId } })
      await prisma.event.create({ data: { title: `${title} ライブ`, date: today, userId } })
    })
    await loginAsAdminRole(page)
    for (const path of ['/schedule', '/schedule?month=0000-01', '/schedule?month=9999-12']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: `${today.getUTCFullYear()}年${today.getUTCMonth() + 1}月の予定` })).toBeVisible()
      for (const kind of ['練習', 'ライブ']) await expect(page.getByRole('main').getByRole('link', { name: `${title} ${kind}` })).toBeVisible()
    }
    await withDatabase((prisma) => deleteByTitle(prisma, { startsWith: title }))
  })

  test('ログインしてから月ごとの予定に戻っても、開こうとした月が出る', async ({ page }) => {
    await page.goto('/schedule?month=2031-05')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.member.email)
    await page.getByLabel('パスワード').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: '2031年5月の予定' })).toBeVisible()
  })
})

test.describe('予定と出欠', () => {
  test('ホームで続けて出欠を答えても、答えた行がその場に残り、押す場所がずれない', async ({ page, browser }) => {
    const first = uniqueTitle('続けて1')
    const second = uniqueTitle('続けて2')
    await loginAsAdminRole(page)
    await createActivity(page, second, '2031-09-07T19:00')
    // 印がいちばん多く付く行（ライブ・あと N 日・未回答）を、Android に多い細い画面で見る
    const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' })
    await createActivity(page, first, `${soon}T19:00`, 'events')

    const member = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage()
    await loginAsNewMember(member)
    const list = member.getByRole('main').getByRole('list').filter({ hasText: second })
    const buttons = (title: string) => list.getByRole('group', { name: `${title}の出欠` })
    // 動きの途中の位置ではなく、割り付けの高さで比べる
    const row = list.getByRole('listitem').filter({ hasText: first })
    const height = () => row.evaluate((element: HTMLElement) => element.offsetHeight)
    const before = await height()
    await buttons(first).getByRole('button', { name: /○/ }).click()
    // 保存が終わったあとも（読み込み直しても）、未回答の予定と同じ一覧にある
    await expect(row).toContainText('○ 1')
    await expect(row).not.toContainText('未回答')
    expect(await height()).toBe(before)
    await member.reload()
    await expect(buttons(first).getByRole('button', { pressed: true })).toHaveText(/○/)
    await buttons(second).getByRole('button', { name: /×/ }).click()
    await expect(member.getByRole('listitem').filter({ hasText: second })).toContainText('× 1')
    await member.context().close()
    // 近い日の予定は、ほかの試しの画面にも出るので消す
    await pressAndAgree(page.getByRole('button', { name: 'この予定を削除' }))
    await page.waitForURL('/events')
  })

  test('返事が遅いときに続けて2回押しても、2回目は、同じ場所に来た別の予定の出欠にならない', async ({ page }) => {
    const title = uniqueTitle('続けて押す出欠')
    await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.siteAdmin.email }, select: { id: true } })
      await prisma.activitySchedule.createMany({ data: [1, 2].map((n) => ({ title: `${title} ${n}`, date: new Date(`2031-07-0${n}T19:00:00Z`), userId })) })
    })
    await loginAsNewMember(page)
    await page.goto('/activity-schedules')
    const join = (n: number) => page.getByRole('group', { name: `${title} ${n}の出欠` }).getByRole('button', { name: /○/ })
    await waitReady(join(1))
    await slowActions(page, '**/activity-schedules', 900)
    const start = await page.evaluate(() => performance.now())
    await tapAt(join(1), start)
    await expect(join(1)).toHaveAttribute('aria-pressed', 'true')
    await expect(join(1)).toBeEnabled()
    // 押しまちがえて、すぐ隣を押し直したときは効く
    const no = page.getByRole('group', { name: `${title} 1の出欠` }).getByRole('button', { name: /×/ })
    expect(await tapAt(no, start + 1_200)).toBe(true)
    // 返事を待つ間に押した分は、数えない（止まっているボタンでも、中の字に当たると囲みまで届く）
    await expect(no).toBeDisabled()
    await tapAt(no.locator('.mark'), start + 1_500)
    await expect(no).toHaveAttribute('aria-pressed', 'true')
    await expect(no).toBeEnabled()
    expect(await tapAt(join(2), start + 2_200)).toBe(false)
    // 間を空ければ、答えられる
    expect(await tapAt(join(2), start + 20_000)).toBe(true)
    await expect(join(2)).toHaveAttribute('aria-pressed', 'true')
    await expect(join(2)).toBeEnabled()
  })

  test('管理者が登録した予定に、メンバーが一覧から出欠を答えられる', async ({ page, browser }) => {
    const title = uniqueTitle('定期練習')
    await loginAsAdminRole(page)
    const scheduleUrl = await createActivity(page, title, '2031-03-08T19:00')

    const member = await newPageAs(browser, 'member')
    await member.goto('/schedule?month=2031-03')
    const row = member.getByRole('listitem').filter({ hasText: title })
    await expect(row).toContainText('3月8日(土) 19:00')
    const buttons = row.getByRole('group', { name: `${title}の出欠` })

    await buttons.getByRole('button', { name: '参加', exact: false }).first().click()
    await expect(buttons.getByRole('button', { pressed: true })).toHaveText(/参加/)
    await expect(row).toContainText('○ 1')

    // 答え直すと、置き換わる
    await buttons.getByRole('button', { name: /不参加/ }).click()
    await expect(buttons.getByRole('button', { pressed: true })).toHaveText(/不参加/)
    await expect(row).toContainText('○ 0')
    await expect(row).toContainText('× 1')

    // 管理者の画面の出欠表に反映されている
    await page.goto(scheduleUrl)
    const attendance = page.locator('table').filter({ hasText: '未回答' })
    await expect(attendance.getByRole('row').filter({ hasText: '× 不参加' })).toContainText(E2E_USERS.member.name)
    await member.context().close()
  })

  test('メンバーには、予定の編集と削除が出ない。管理者は編集・削除できる', async ({ page, browser }) => {
    const title = uniqueTitle('編集と削除')
    await loginAsAdminRole(page)
    const scheduleUrl = await createActivity(page, title, '2031-03-15T19:00')

    const member = await newPageAs(browser, 'member')
    await member.goto(scheduleUrl)
    await expect(member.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(member.getByRole('link', { name: '編集', exact: true })).toHaveCount(0)
    await expect(member.getByRole('button', { name: 'この予定を削除' })).toHaveCount(0)
    await member.goto(`${scheduleUrl}/edit`)
    await expect(member).toHaveURL('/')
    await member.context().close()

    // 管理者の「編集」は、出欠・準備・コメントを送った先ではなく、いちばん上（題名の上の、日時の行の右）に1つだけ出る
    const edit = page.getByRole('link', { name: '編集', exact: true })
    await expect(edit).toHaveCount(1)
    expect((await edit.boundingBox())!.y).toBeLessThan((await page.getByRole('heading', { level: 1, name: title }).boundingBox())!.y)
    await edit.click()
    await page.getByLabel('題名').fill(`${title} 改`)
    // iPhone の選ぶ画面は、開いただけで今の時刻（21:03 など）が入る。きりのよい時刻でなくても登録できる
    await page.getByLabel('日時').fill('2031-03-15T21:03')
    await page.getByLabel('終わりの時刻').fill('20:00')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '終わりが、始まりより前の時刻になっています' })).toBeInViewport()
    await expect(page.getByLabel('日時')).toHaveValue('2031-03-15T21:03')
    await page.getByLabel('終わりの時刻').fill('23:30')
    await page.getByRole('radiogroup', { name: '懇親会' }).getByRole('radio', { name: 'なし' }).check()
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page.getByRole('heading', { level: 1, name: `${title} 改` })).toBeVisible()
    await expect(page.getByRole('row', { name: /^日時/ })).toContainText('2031年3月15日(土) 21:03〜23:30')
    await expect(page.getByRole('row', { name: '懇親会 なし' })).toBeVisible()
    // 終わりは、あとから空にできる
    await page.getByRole('link', { name: '編集', exact: true }).click()
    await expect(page.getByLabel('終わりの時刻')).toHaveValue('23:30')
    await clearTime(page.getByLabel('終わりの時刻'))
    await page.getByRole('radiogroup', { name: '懇親会' }).getByRole('radio', { name: '未定' }).check()
    await pressByKey(page.getByRole('button', { name: '更新する' }))
    await expect(page.getByRole('row', { name: /^日時/ })).toContainText(/21:03(?!〜)/)
    await expect(page.getByRole('row', { name: /^懇親会/ })).toHaveCount(0)
    await pressAndAgree(page.getByRole('button', { name: 'この予定を削除' }))
    await page.waitForURL('/activity-schedules')
    const response = await page.goto(scheduleUrl)
    expect(response?.status()).toBe(404)
  })

  test('終わりの時刻は、入っているときだけ「消す」が出て、押すと空になる。そのまま保存できる', async ({ page }) => {
    await loginAsAdminRole(page)
    const title = uniqueTitle('終わりを消す')
    await page.goto('/activity-schedules/new')
    const end = page.getByLabel('終わりの時刻')
    const clear = clearButton(page, '終わりの時刻')
    await waitReady(page.getByRole('button', { name: '登録する' }))
    await expect(clear).toHaveCount(0)
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('日時').fill('2031-03-15T13:00')
    await end.fill('17:00')
    await clear.click()
    await expect(end).toHaveValue('')
    await expect(clear).toHaveCount(0)
    // 欄へは移らない（iPhone では、選ぶ画面が開いて、今の時刻が入る）
    await expect(end).not.toBeFocused()
    await end.fill('18:00')
    await page.getByRole('button', { name: '登録する' }).click()
    await expect(page.getByRole('row', { name: /^日時/ })).toContainText('13:00〜18:00')

    // 保存してある終わりも消せる。「正しくない入力」が残らず、そのまま送れる
    await page.getByRole('link', { name: '編集', exact: true }).click()
    await waitReady(clear)
    await clear.click()
    await expect(end).toHaveValue('')
    expect(await end.evaluate((input: HTMLInputElement) => input.validity.badInput)).toBe(false)
    await pressByKey(page.getByRole('button', { name: '更新する' }))
    await expect(page.getByRole('row', { name: /^日時/ })).toContainText(/13:00(?!〜)/)
    await withDatabase((prisma) => deleteByTitle(prisma, { startsWith: title }))
  })

  test('予定を開いた1画面目で、自分の出欠を答えられる（内容が長くても）', async ({ page, browser }) => {
    await loginAsAdminRole(page)
    const title = uniqueTitle('長い内容')
    await page.goto('/activity-schedules/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('日時').fill('2031-06-07T13:00')
    await page.getByLabel('場所', { exact: true }).fill('スタジオ難波')
    await page.getByLabel('内容').fill('持ち物の説明\n'.repeat(40))
    await page.getByRole('button', { name: '登録する' }).click()
    await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)

    const member = await newPageAs(browser, 'member')
    await member.setViewportSize({ width: 390, height: 664 })
    await member.goto(page.url())
    const buttons = member.getByRole('group', { name: `${title}の出欠` })
    for (const name of ['○ 参加', '△ 未定', '× 不参加']) await expect(buttons.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
    await member.context().close()
  })

  test('未回答の人がいると、催促の文面をコピーできる', async ({ page, browserName }) => {
    const title = uniqueTitle('催促')
    await loginAsAdminRole(page)
    const url = await createActivity(page, title, '2031-06-14T19:00')
    await expect(page.getByText('未回答の人には、2日前の18時台にメールが届きます（お知らせメールを止めている人を除く）。')).toBeVisible()
    const copy = page.getByRole('button', { name: '催促の文面をコピー' })
    await expect(copy).toBeVisible()
    const text = await copiedText(page, copy, browserName)
    expect(text).toContain(`【出欠のお願い】\n${title}\n日時: 2031年6月14日(土) 19:00`)
    expect(text).toContain(E2E_USERS.member.name)
    // 見ている本人は、まだ答えていなくても、文面に入れない（自分あての催促にしない）
    expect(text.split(/[、\n]/)).not.toContain(`${E2E_USERS.admin.name}さん`)
    expect(text.endsWith(new URL(url).pathname)).toBe(true)
  })

  test('もう始まった予定には、催促の文面のボタンを出さない（出欠は、その日のうちは答えられる）', async ({ page }) => {
    const title = uniqueTitle('始まった')
    const { id } = await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title, content: '', date: instantToWallClock(new Date()) }, select: { id: true } }))
    await loginAsAdminRole(page)
    await page.goto(`/activity-schedules/${id}`)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByRole('rowheader', { name: /^未回答（\d+）$/ })).toBeVisible()
    await expect(page.getByRole('main').getByRole('group').getByRole('button', { name: '○ 参加' }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: '催促の文面をコピー' })).toHaveCount(0)
  })

  test('管理者は、ほかの人の出欠をまとめて入れられる。あとから本人が答えた分は変えない。メンバーには出ない', async ({ page, browser }) => {
    // 何人分ものログインと操作を通すので、いちばん遅いブラウザでは30秒に届くことがある
    test.setTimeout(60_000)
    await loginAsAdminRole(page)
    const url = await createActivity(page, uniqueTitle('代わりの出欠'), '2031-06-21T19:00')
    const [first, second, third] = [await createTempMember(), await createTempMember(), await createTempMember()]
    await page.reload()
    const answers = page.locator('table').filter({ hasText: '未回答' })
    const nameIn = (label: string, name: string) => answers.getByRole('row').filter({ hasText: label }).getByRole('link', { name, exact: true })
    const form = page.locator('.proxy-attendance form')
    const choose = (on: Locator, name: string, answer: string) => on.getByRole('radiogroup', { name: `${name} の出欠` }).getByRole('radio', { name: answer, exact: true }).check()
    await expect(nameIn('未回答', first.name)).toBeVisible()

    await page.getByText('ほかの人の出欠を入れる').click()
    await choose(form, first.name, '参加')
    await choose(form, second.name, '不参加')
    await choose(form, third.name, '未定')
    // 画面を開いたあとに、本人が答えた
    const own = await (await browser.newContext()).newPage()
    await loginWith(own, third.email, E2E_PASSWORD)
    await own.goto(url)
    await own.getByRole('main').getByRole('group').getByRole('button', { name: '○ 参加' }).first().click()
    await expect(own.getByRole('main').getByRole('group').getByRole('button', { name: '○ 参加' }).first()).toHaveAttribute('aria-pressed', 'true')
    await own.context().close()

    await form.getByRole('button', { name: '出欠を保存する' }).click()
    await expect(form.getByRole('status')).toHaveText(`2人の出欠を保存しました。${third.name} さんは回答が変わっていたので、変えていません。`)
    await expect(nameIn('○ 参加', first.name)).toBeVisible()
    await expect(nameIn('× 不参加', second.name)).toBeVisible()
    await expect(nameIn('○ 参加', third.name)).toBeVisible()
    await expect(form.getByRole('radiogroup', { name: `${third.name} の出欠` }).getByRole('radio', { name: '参加', exact: true })).toBeChecked()

    await form.getByRole('button', { name: '出欠を保存する' }).click()
    await expect(form.getByRole('alert')).toHaveText('変えたところがありません')
    await choose(form, first.name, '未回答')
    await form.getByRole('button', { name: '出欠を保存する' }).click()
    await expect(form.getByRole('status')).toHaveText('1人の出欠を保存しました。')
    await expect(nameIn('未回答', first.name)).toBeVisible()

    // 画面を動かすプログラムが届かなくても、結果が見える
    const slow = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
    const early = await slow.newPage()
    await early.goto(url)
    await early.getByText('ほかの人の出欠を入れる').click()
    await choose(early.locator('.proxy-attendance form'), first.name, '不参加')
    await early.getByRole('button', { name: '出欠を保存する' }).click()
    await expect(early.getByText('1人の出欠を保存しました。')).toBeVisible()
    await slow.close()

    // 遅れて届いたときは、結果の知らせまで送る
    const phone = await newPageAs(browser, 'admin')
    await phone.setViewportSize({ width: 390, height: 664 })
    await phone.route('**/_next/static/chunks/**/*.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.continue()
    })
    await phone.goto(url, { waitUntil: 'commit' })
    await phone.getByText('ほかの人の出欠を入れる').click()
    await choose(phone.locator('.proxy-attendance form'), first.name, '未定')
    await phone.getByRole('button', { name: '出欠を保存する' }).click()
    await expect(phone.getByText('1人の出欠を保存しました。')).toBeInViewport({ timeout: 15_000 })
    await phone.context().close()

    const other = await newPageAs(browser, 'member')
    await other.goto(url)
    await expect(other.getByRole('heading', { name: 'メンバーの出欠' })).toBeVisible()
    await expect(other.getByText('ほかの人の出欠を入れる')).toHaveCount(0)
    await other.context().close()
  })

  test('前に使った場所のボタンで、場所と地図が入る。打ち直すと、前の地図は残らない', async ({ page }) => {
    const place = uniqueTitle('スタジオ')
    const map = 'https://maps.app.goo.gl/e2eplace'
    await loginAsAdminRole(page)
    await page.goto('/activity-schedules/new')
    await page.getByLabel('題名').fill(uniqueTitle('もとの場所'))
    await page.getByLabel('日時').fill('2031-06-28T19:00')
    await page.getByLabel('場所', { exact: true }).fill(place)
    await page.getByLabel('地図の URL').fill(map)
    await page.getByRole('button', { name: '登録する' }).click()
    await page.waitForURL(/\/activity-schedules\/(?!new)/)

    await page.goto('/activity-schedules/new')
    const choice = page.getByRole('group', { name: '前に使った場所' }).getByRole('button', { name: place, exact: true })
    await choice.click()
    await expect(page.getByLabel('場所', { exact: true })).toHaveValue(place)
    await expect(page.getByLabel('地図の URL')).toHaveValue(map)
    await page.getByLabel('場所', { exact: true }).fill('別のスタジオ')
    await expect(page.getByLabel('地図の URL')).toHaveValue('')
    await choice.click()
    await page.getByLabel('題名').fill(uniqueTitle('同じ場所'))
    await page.getByLabel('日時').fill('2031-06-29T19:00')
    await page.getByRole('button', { name: '登録する' }).click()
    await page.waitForURL(/\/activity-schedules\/(?!new)/)
    await expect(page.getByRole('main').getByRole('link', { name: /地図/ }).first()).toHaveAttribute('href', map)

  })

  test('遅い回線で、画面の準備が終わる前に直した課題曲も失わない', async ({ page }) => {
    const parts = [E2E_USERS.member, E2E_USERS.member2, E2E_USERS.member].map(({ name }) => ({ instrument: 'guitar', player: name }))
    const songs = [{ title: '直す曲', sheetUrl: '', youtubeUrl: '', parts }, { title: 'そのままの曲', sheetUrl: '', youtubeUrl: '', parts: [] }]
    const { id } = await withDatabase((prisma) => prisma.event.create({ data: { title: uniqueTitle('準備の前に直す'), content: '', date: new Date('2031-07-05T18:00:00Z'), songs: JSON.stringify(songs) }, select: { id: true } }))
    await loginAsAdminRole(page)
    const release = await holdScripts(page)
    await page.goto(`/events/${id}/edit`, { waitUntil: 'commit' })
    const song = page.getByRole('group', { name: '課題曲 1' })
    await song.getByLabel('曲名', { exact: true }).fill('直した曲')
    await song.getByLabel('楽譜の URL').fill('https://example.com/sheet')
    await song.getByLabel('課題曲 1 の担当 2 の楽器').selectOption('bass')
    await song.getByLabel('課題曲 1 の担当 2 の名前', { exact: true }).selectOption(E2E_USERS.admin.name)
    await song.getByLabel('課題曲 1 の担当 3 の名前', { exact: true }).selectOption('そのほか（名前を入れる）')
    const button = page.getByRole('button', { name: '更新する' })
    await release(button)
    await song.getByLabel('課題曲 1 の担当 3 の名前（登録していない人）').fill('ゲストの人')
    await button.click()
    await page.waitForURL(`/events/${id}`)
    const saved = await withDatabase((prisma) => prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } }))
    expect(JSON.parse(String(saved.songs))).toMatchObject([
      { title: '直した曲', sheetUrl: 'https://example.com/sheet', parts: [parts[0], { instrument: 'bass', player: E2E_USERS.admin.name }, { instrument: 'guitar', player: 'ゲストの人' }] },
      { title: 'そのままの曲', parts: [] },
    ])
  })

  test('課題曲の順番を、「↑」「↓」で入れ替えられる。担当も一緒に動く', async ({ page }) => {
    const [guitar, bass] = [{ instrument: 'guitar', player: E2E_USERS.member.name }, { instrument: 'bass', player: E2E_USERS.member2.name }]
    const songs = [['1番目の曲', [guitar]], ['2番目の曲', []], ['3番目の曲', [bass]]].map(([title, parts]) => ({ title, sheetUrl: '', youtubeUrl: '', parts }))
    const { id } = await withDatabase((prisma) => prisma.event.create({ data: { title: uniqueTitle('順番を入れ替える'), content: '', date: new Date('2031-07-06T18:00:00Z'), songs: JSON.stringify(songs) }, select: { id: true } }))
    await loginAsAdminRole(page)
    await page.goto(`/events/${id}/edit`)
    const name = (number: number) => page.getByRole('group', { name: `課題曲 ${number}` }).getByLabel('曲名', { exact: true })
    const move = (label: string) => page.getByRole('button', { name: label, exact: true })
    const update = page.getByRole('button', { name: '更新する' })
    await waitReady(update)
    // 端の曲は、その先へは動かせない
    await expect(move('課題曲 1 を上へ')).toBeDisabled()
    await expect(move('課題曲 3 を下へ')).toBeDisabled()
    await move('課題曲 3 を上へ').click()
    await expect(name(2)).toHaveValue('3番目の曲')
    await expect(name(3)).toHaveValue('2番目の曲')
    await move('課題曲 1 を下へ').click()
    await expect(name(1)).toHaveValue('3番目の曲')
    await expect(name(2)).toHaveValue('1番目の曲')
    await update.click()
    await page.waitForURL(`/events/${id}`)
    const saved = await withDatabase((prisma) => prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } }))
    expect(JSON.parse(String(saved.songs))).toMatchObject([
      { title: '3番目の曲', parts: [bass] },
      { title: '1番目の曲', parts: [guitar] },
      { title: '2番目の曲', parts: [] },
    ])
  })

  test('課題曲が1曲だけのときは、「↑」「↓」を出さない', async ({ page }) => {
    const { id } = await withDatabase((prisma) => prisma.event.create({ data: { title: uniqueTitle('1曲だけ'), content: '', date: new Date('2031-07-07T18:00:00Z'), songs: JSON.stringify([{ title: 'ひとつの曲', sheetUrl: '', youtubeUrl: '', parts: [] }]) }, select: { id: true } }))
    await loginAsAdminRole(page)
    await page.goto(`/events/${id}/edit`)
    await expect(page.getByRole('group', { name: '課題曲 1' }).getByLabel('曲名', { exact: true })).toHaveValue('ひとつの曲')
    await expect(page.getByRole('button', { name: /^課題曲 1 を(上|下)へ$/ })).toHaveCount(0)
  })

  test('課題曲の担当を外したまま別のページへ行き、「戻る」で帰っても、担当が入れ替わらない。その間にほかの人が入れた担当も残る', async ({ page }) => {
    const [vocal, bass, drums] = [E2E_USERS.member, E2E_USERS.member2, E2E_USERS.admin].map(({ name }, i) => ({ instrument: ['vocal', 'bass', 'drums'][i], player: name }))
    const song = (title: string, parts: object[]) => ({ title, sheetUrl: '', youtubeUrl: '', parts })
    const { id } = await withDatabase((prisma) =>
      prisma.event.create({
        data: { title: uniqueTitle('担当の途中で戻る'), content: '', date: new Date('2031-07-05T18:00:00Z'), songs: JSON.stringify([song('1曲目', [vocal, bass]), song('2曲目', [drums])]) },
        select: { id: true },
      })
    )
    await loginAsAdminRole(page)
    await page.goto(`/events/${id}/edit`)
    const first = page.getByRole('group', { name: '課題曲 1' })
    const button = page.getByRole('button', { name: '更新する' })
    await waitReady(button)
    await first.getByRole('button', { name: '担当 1 を外す' }).click()
    await expect(first.getByLabel('課題曲 1 の担当 2 の名前', { exact: true })).toHaveCount(0)
    // サイトの中の移動ではなく、全部を読み込み直す移動
    await page.goto('/privacy')
    const now = [song('1曲目', [{ instrument: 'piano', player: 'ゲストの人' }, vocal, bass]), song('2曲目', [drums])]
    await withDatabase((prisma) => prisma.event.update({ where: { id }, data: { songs: JSON.stringify(now) } }))
    await page.goBack()
    await waitReady(button)
    await expect(first.getByLabel('課題曲 1 の担当 2 の名前', { exact: true })).toHaveValue(vocal.player)
    await button.click()
    await page.waitForURL(`/events/${id}`)
    const saved = await withDatabase((prisma) => prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } }))
    expect(JSON.parse(String(saved.songs))).toMatchObject(now)
  })

  test('課題曲の担当は、メンバーから選べる。登録していない人も入れられ、前の曲と同じ担当を写せる', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    await page.getByLabel('題名').fill(uniqueTitle('担当を選ぶ'))
    await page.getByLabel('日時').fill('2031-07-05T18:00')
    const song = (number: number) => page.getByRole('group', { name: `課題曲 ${number}` })
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    await song(1).getByLabel('曲名', { exact: true }).fill('1曲目')
    await song(1).getByRole('button', { name: '担当を追加' }).click()
    await song(1).getByLabel('課題曲 1 の担当 1 の名前', { exact: true }).selectOption(E2E_USERS.member.name)
    await song(1).getByRole('button', { name: '担当を追加' }).click()
    // 楽器は、まだ無いものが選ばれる
    const instrument = (part: number) => song(1).getByLabel(`課題曲 1 の担当 ${part} の楽器`)
    expect(await instrument(2).inputValue()).not.toBe(await instrument(1).inputValue())
    await song(1).getByLabel('課題曲 1 の担当 2 の名前', { exact: true }).selectOption('そのほか（名前を入れる）')
    await song(1).getByLabel('課題曲 1 の担当 2 の名前（登録していない人）').fill('ゲストの人')
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    await song(2).getByLabel('曲名', { exact: true }).fill('2曲目')
    await song(2).getByRole('button', { name: '前の曲と同じ担当' }).click()
    await expect(song(2).getByLabel('課題曲 2 の担当 2 の名前（登録していない人）')).toHaveValue('ゲストの人')
    await page.getByRole('button', { name: '登録する' }).click()
    await page.waitForURL(/\/events\/(?!new)/)
    const rows = page.getByRole('table').filter({ hasText: '曲名' }).getByRole('row')
    for (const title of ['1曲目', '2曲目']) {
      await expect(rows.filter({ hasText: title })).toContainText(E2E_USERS.member.name)
      await expect(rows.filter({ hasText: title })).toContainText('ゲストの人')
    }
  })

  test('空いている担当に入った人を、次の曲や新しいライブへ写しても、写した先の担当には、空きだった印が付かない', async ({ page }) => {
    const part = { instrument: 'bass', player: E2E_USERS.member.name }
    const songs = [{ title: '1曲目', sheetUrl: '', youtubeUrl: '', parts: [{ ...part, slot: true }] }]
    const title = uniqueTitle('写す担当')
    const { id } = await withDatabase((prisma) => prisma.event.create({ data: { title, content: '', date: new Date('2031-07-05T18:00:00Z'), songs: JSON.stringify(songs) }, select: { id: true } }))
    const savedParts = async (eventId: string) => {
      const saved = await withDatabase((prisma) => prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { songs: true } }))
      return (JSON.parse(String(saved.songs)) as { parts: unknown }[]).map((song) => song.parts)
    }
    await loginAsAdminRole(page)
    await page.goto(`/events/${id}/edit`)
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    const second = page.getByRole('group', { name: '課題曲 2' })
    await second.getByLabel('曲名', { exact: true }).fill('2曲目')
    await second.getByRole('button', { name: '前の曲と同じ担当' }).click()
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(`/events/${id}`)
    expect(await savedParts(id)).toEqual([songs[0].parts, [part]])

    await page.getByRole('link', { name: 'この予定をもとに登録' }).click()
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await page.getByLabel('日時').fill('2031-08-02T18:00')
    await pressByKey(page.getByRole('button', { name: '登録する' }))
    await page.waitForURL((url) => /\/events\/c[a-z0-9]{20,}$/.test(url.pathname) && !url.pathname.endsWith(id))
    expect(await savedParts(new URL(page.url()).pathname.split('/').at(-1)!)).toEqual([[part], [part]])
  })

  test('課題曲の担当に、一覧に無い楽器を名前で入れられる。開き直しても、名前が入っている', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    await page.getByLabel('題名').fill(uniqueTitle('その他の楽器'))
    await page.getByLabel('日時').fill('2031-07-05T18:00')
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    const song = page.getByRole('group', { name: '課題曲 1' })
    await song.getByLabel('曲名', { exact: true }).fill('1曲目')
    const instrument = (part: number) => song.getByLabel(`課題曲 1 の担当 ${part} の楽器`, { exact: true })
    const name = (part: number) => song.getByLabel(`課題曲 1 の担当 ${part} の楽器（名前）`)
    const player = (part: number) => song.getByLabel(`課題曲 1 の担当 ${part} の名前`, { exact: true })
    // 担当は、行を足せば「その他」をいくつでも入れられる
    for (const part of [1, 2, 3]) {
      await song.getByRole('button', { name: '担当を追加' }).click()
      // 「その他」を選ぶまで、名前の欄は出ない
      await expect(name(part)).toHaveCount(0)
      await instrument(part).selectOption('other')
    }
    await name(1).fill('タンバリン')
    await name(2).fill('アコーディオンとタンバリンと鈴')
    await player(1).selectOption(E2E_USERS.member.name)
    await player(2).selectOption(E2E_USERS.member2.name)
    await player(3).selectOption(E2E_USERS.admin.name)
    // スマホの幅でも、欄が枠からはみ出さない
    await page.setViewportSize({ width: 390, height: 664 })
    expect(await song.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.getByRole('button', { name: '登録する' }).click()
    await page.waitForURL(/\/events\/(?!new)/)
    const row = page.getByRole('table').filter({ hasText: '曲名' }).getByRole('row').filter({ hasText: '1曲目' })
    await expect(row).toContainText(`🎵タンバリン ${E2E_USERS.member.name}`)
    await expect(row).toContainText(`🎵アコーディオンとタンバリンと鈴 ${E2E_USERS.member2.name}`)
    // 名前を書かなかった担当は、「その他」のまま
    await expect(row.getByRole('img', { name: 'その他', exact: true })).toBeVisible()

    const id = page.url().split('/').at(-1)!
    await page.goto(`/events/${id}/edit`)
    await expect(instrument(1)).toHaveValue('other')
    await expect(name(1)).toHaveValue('タンバリン')
    await expect(name(2)).toHaveValue('アコーディオンとタンバリンと鈴')
    await expect(name(3)).toHaveValue('')
    // 一覧にある楽器の名前に書き直したら、一覧の楽器で保存する。一覧の楽器に選び直したら、名前の欄は消える
    await name(1).fill('ドラム')
    await instrument(2).selectOption('bass')
    await expect(name(2)).toHaveCount(0)
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(`/events/${id}`)
    const saved = await withDatabase((prisma) => prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } }))
    expect(JSON.parse(String(saved.songs))[0].parts).toEqual([
      { instrument: 'drums', player: E2E_USERS.member.name },
      { instrument: 'bass', player: E2E_USERS.member2.name },
      { instrument: 'other', player: E2E_USERS.admin.name },
    ])
  })

  test('パソコンの幅では、「その他」の担当の行も、ほかの楽器の行と同じ段に、人の欄と「外す」が並ぶ', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    await waitReady(page.getByRole('button', { name: '登録する' }))
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    const song = page.getByRole('group', { name: '課題曲 1' })
    for (let part = 1; part <= 2; part++) await song.getByRole('button', { name: '担当を追加' }).click()
    await song.getByLabel('課題曲 1 の担当 2 の楽器', { exact: true }).selectOption('other')
    await song.getByLabel('課題曲 1 の担当 2 の楽器（名前）').fill('エレクトリックバイオリン')
    const top = async (field: Locator) => (await field.boundingBox())!.y
    // 楽器の欄から、人の欄と「外す」が、どれだけ下にあるか。「その他」の行だけ、下の段に折れない
    const drop = async (part: number) => {
      const instrument = await top(song.getByLabel(`課題曲 1 の担当 ${part} の楽器`, { exact: true }))
      return [await top(song.getByLabel(`課題曲 1 の担当 ${part} の名前`, { exact: true })), await top(song.getByRole('button', { name: `担当 ${part} を外す` }))].map((y) => y - instrument)
    }
    const [usual, other] = [await drop(1), await drop(2)]
    for (const i of [0, 1]) expect(Math.abs(other[i] - usual[i])).toBeLessThan(16)
    // 名前の欄は、読める幅を保つ
    expect((await song.getByLabel('課題曲 1 の担当 2 の楽器（名前）').boundingBox())!.width).toBeGreaterThan(80)
  })

  test('担当の行を外しても、外した行に書いた楽器の名前や、選びかけの欄が、残った行に出ない', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    await waitReady(page.getByRole('button', { name: '登録する' }))
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    const song = page.getByRole('group', { name: '課題曲 1' })
    const instrument = (part: number) => song.getByLabel(`課題曲 1 の担当 ${part} の楽器`, { exact: true })
    const name = (part: number) => song.getByLabel(`課題曲 1 の担当 ${part} の楽器（名前）`)
    const player = (part: number) => song.getByLabel(`課題曲 1 の担当 ${part} の名前`, { exact: true })
    for (let part = 1; part <= 3; part++) await song.getByRole('button', { name: '担当を追加' }).click()
    // 1行目: 「その他」に名前を書いてから、ドラムに変える。人は「そのほか」を選んだだけにする
    await instrument(1).selectOption('other')
    await name(1).fill('カズー')
    await instrument(1).selectOption('drums')
    await player(1).selectOption('そのほか（名前を入れる）')
    // 2行目も同じ楽器にする（外す行と同じ値の行が、すぐ下にある）
    await instrument(2).selectOption('drums')
    await player(3).selectOption(E2E_USERS.member.name)
    await song.getByRole('button', { name: '担当 1 を外す' }).click()
    await expect(player(3)).toHaveCount(0)
    // キーボードの位置は、同じ位置の「外す」に残る（押したボタンは、行ごと消える）
    await expect(song.getByRole('button', { name: '担当 1 を外す' })).toBeFocused()
    // 残った行は、もとのまま
    await expect(instrument(1)).toHaveValue('drums')
    await expect(player(1)).toHaveValue('')
    await expect(player(2)).toHaveValue(E2E_USERS.member.name)
    await instrument(1).selectOption('other')
    await expect(name(1)).toHaveValue('')
    // 足した行に書いた名前は、上の行を外しても、その行に残る
    await song.getByRole('button', { name: '担当を追加' }).click()
    await instrument(3).selectOption('other')
    await name(3).fill('ギロ')
    await song.getByRole('button', { name: '担当 2 を外す' }).click()
    await expect(name(2)).toHaveValue('ギロ')
    await expect(name(1)).toHaveValue('')
    // 最後の行を外したら1つ前の「外す」へ、行が無くなったら「担当を追加」へ移る
    await song.getByRole('button', { name: '担当 2 を外す' }).click()
    await expect(song.getByRole('button', { name: '担当 1 を外す' })).toBeFocused()
    await song.getByRole('button', { name: '担当 1 を外す' }).click()
    await expect(song.getByRole('button', { name: '担当を追加' })).toBeFocused()
  })

  test('遅い回線で、画面の準備が終わる前に「その他」を選んでも、楽器の名前の欄が出る', async ({ page }) => {
    const parts = [{ instrument: 'vocal', player: E2E_USERS.member.name }, { instrument: 'タンバリン', player: E2E_USERS.member2.name, slot: true }]
    const songs = [{ title: '直す曲', sheetUrl: '', youtubeUrl: '', parts }]
    const { id } = await withDatabase((prisma) => prisma.event.create({ data: { title: uniqueTitle('準備の前にその他'), content: '', date: new Date('2031-07-05T18:00:00Z'), songs: JSON.stringify(songs) }, select: { id: true } }))
    await loginAsAdminRole(page)
    const release = await holdScripts(page)
    await page.goto(`/events/${id}/edit`, { waitUntil: 'commit' })
    const song = page.getByRole('group', { name: '課題曲 1' })
    await song.getByLabel('課題曲 1 の担当 1 の楽器', { exact: true }).selectOption('other')
    const button = page.getByRole('button', { name: '更新する' })
    await release(button)
    await song.getByLabel('課題曲 1 の担当 1 の楽器（名前）').fill('カズー')
    // 書いてあった名前と、空きに入った印は、そのまま
    await expect(song.getByLabel('課題曲 1 の担当 2 の楽器（名前）')).toHaveValue('タンバリン')
    await button.click()
    await page.waitForURL(`/events/${id}`)
    const saved = await withDatabase((prisma) => prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } }))
    expect(JSON.parse(String(saved.songs))[0].parts).toEqual([{ instrument: 'カズー', player: E2E_USERS.member.name }, parts[1]])
  })

  test('管理者が準備を足して担当を決めると、担当の人のホームに出て、済みにすると消える', async ({ page, browser }) => {
    const title = uniqueTitle('準備のある練習')
    await loginAsAdminRole(page)
    const url = await createActivity(page, title, '2031-08-09T19:00')
    const member = await (await browser.newContext()).newPage()
    const { name } = await loginAsNewMember(member)
    await page.reload()

    await page.getByText('準備を足す').click()
    const titles = page.getByLabel('準備（1行に1つ）')
    // いつもの準備が入っている。1つを書き換えて足す
    await expect(titles).toHaveValue('スタジオの予約\n写真の撮影\n活動報告')
    // 断られたあとに足しても、欄は開いたまま（断られずに足せたときと同じ）。前の知らせは残らない
    await titles.fill('あ'.repeat(101))
    await page.getByRole('button', { name: '足す', exact: true }).click()
    const refused = page.locator('#tasks').getByRole('alert').filter({ hasText: '100文字以内' })
    await expect(refused).toBeVisible()
    await titles.fill('スタジオの予約\n写真の撮影\nアンプを運ぶ')
    await page.getByRole('button', { name: '足す', exact: true }).click()
    const row = (on: Page, task: string) => on.locator('#tasks').getByRole('listitem').filter({ hasText: task })
    await expect(row(page, 'アンプを運ぶ')).toContainText('担当: 未定')
    await expect(titles).toHaveValue('')
    await expect(titles).toBeVisible()
    await expect(refused).toHaveCount(0)

    await page.getByText('担当を決める', { exact: true }).click()
    await page.getByRole('combobox', { name: '写真の撮影' }).selectOption({ label: name })
    await page.getByRole('button', { name: '担当を保存する' }).click()
    await expect(page.getByText('担当を保存しました。')).toBeVisible()
    await expect(row(page, '写真の撮影')).toContainText(`担当: ${name}`)
    await expect(page.getByRole('combobox', { name: '写真の撮影' }).locator('option:checked')).toHaveText(name)
    await pressAndAgree(page.getByRole('button', { name: '「アンプを運ぶ」を削除' }))
    await expect(row(page, 'アンプを運ぶ')).toHaveCount(0)
    // ほかの操作をしたら、前の操作の知らせは消える
    await expect(page.getByText('担当を保存しました。')).toHaveCount(0)
    // 担当の決まっていない準備は、管理者のホームに出る
    await page.goto('/')
    await expect(page.getByRole('listitem').filter({ hasText: title }).filter({ hasText: 'スタジオの予約' })).toBeVisible()

    // 担当の人は、ホームから開いて済みにする
    await member.goto('/')
    const todo = member.getByRole('listitem').filter({ hasText: title }).filter({ hasText: '写真の撮影' })
    await todo.getByRole('link').click()
    await member.waitForURL(`${url}#tasks`)
    await expectBelowMenu(member.getByRole('heading', { name: '準備', exact: true }))
    await expect(member.getByText('準備を足す')).toHaveCount(0)
    await expect(member.getByRole('button', { name: '「スタジオの予約」を済みにする' })).toHaveCount(0)
    // 続けて2回押して、2回目が、同じ場所に入れ替わって出た「取り消す」「外れる」に当たっても、押したことにならない
    const finish = member.getByRole('button', { name: '「写真の撮影」を済みにする' })
    await waitReady(finish)
    await slowActions(member, url, 900)
    const start = await member.evaluate(() => performance.now())
    await tapAt(finish, start)
    await expect(row(member, '写真の撮影')).toContainText('済み')
    // 返事が遅いときは、返事が来てから数える
    expect(await tapAt(member.getByRole('button', { name: '「写真の撮影」の済みを取り消す' }), start + 1_200)).toBe(false)
    await member.unroute(url)
    // 空いている準備には、自分で入れて、外れられる
    await tapAt(member.getByRole('button', { name: '「スタジオの予約」の担当に入る' }), start + 20_000)
    await expect(row(member, 'スタジオの予約')).toContainText(`担当: ${name}`)
    const leave = member.getByRole('button', { name: '「スタジオの予約」の担当から外れる' })
    expect(await tapAt(leave, start + 20_400)).toBe(false)
    expect(await tapAt(leave, start + 40_000)).toBe(true)
    await expect(row(member, 'スタジオの予約')).toContainText('担当: 未定')
    await member.goto('/')
    await expect(member.getByRole('heading', { name: 'ホーム' })).toBeVisible()
    await expect(todo).toHaveCount(0)
    await member.context().close()
    // 担当の決まっていない準備は、ほかの試しの管理者のホームにも出るので消す
    await page.goto(url)
    await pressAndAgree(page.getByRole('button', { name: 'この予定を削除' }))
    await page.waitForURL('/activity-schedules')
  })

  test('担当を選ぶ間にほかの人が入ったら、そこだけがいまの担当に変わり、ほかの選択は残る', async ({ page }) => {
    await loginAsAdminRole(page)
    const url = await createActivity(page, uniqueTitle('担当のぶつかり'), '2031-08-10T19:00')
    const [first, second] = [await createTempMember(), await createTempMember()]
    await withDatabase((prisma) => prisma.scheduleTask.createMany({ data: ['スタジオの予約', '写真の撮影'].map((title) => ({ title, activityScheduleId: url.split('/').pop()! })) }))
    await page.reload()
    await page.getByText('担当を決める', { exact: true }).click()
    const [studio, photo] = ['スタジオの予約', '写真の撮影'].map((name) => page.getByRole('combobox', { name }))
    await studio.selectOption({ label: first.name })
    await photo.selectOption({ label: first.name })
    await withDatabase(async (prisma) => {
      const { id } = await prisma.user.findUniqueOrThrow({ where: { email: second.email }, select: { id: true } })
      await prisma.scheduleTask.updateMany({ where: { title: '写真の撮影', activityScheduleId: url.split('/').pop()! }, data: { userId: id } })
    })
    const save = page.getByRole('button', { name: '担当を保存する' })
    await save.click()
    await expect(page.getByText('ほかの人が先に変更した準備があります。')).toBeVisible()
    await expect(photo.locator('option:checked')).toHaveText(second.name)
    await expect(studio.locator('option:checked')).toHaveText(first.name)
    await save.click()
    await expect(page.getByText('担当を保存しました。')).toBeVisible()
    await expect(page.locator('#tasks').getByRole('listitem').filter({ hasText: 'スタジオの予約' })).toContainText(`担当: ${first.name}`)
    await pressAndAgree(page.getByRole('button', { name: 'この予定を削除' }))
    await page.waitForURL('/activity-schedules')
  })

  test('自動の催促の受け口は、だれが何度呼んでも、送ったかどうかを返さない', async ({ request }) => {
    for (let i = 0; i < 2; i++) {
      const response = await request.get('/api/cron/reminders')
      expect(response.status()).toBe(200)
      expect(await response.json()).toEqual({ ok: true })
    }
  })

  test('前の予定をもとに登録すると、日時のほかが入っている。場所を変えれば地図も変わる。元の予定は変わらない', async ({ page }) => {
    const title = uniqueTitle('もとの予定')
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('日時').fill('2031-06-21T18:00')
    await page.getByLabel('場所', { exact: true }).fill('ライブハウス梅田')
    await page.getByLabel('内容').fill('集合は30分前です')
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    await page.getByLabel('曲名').fill('春の歌')
    await page.getByRole('button', { name: '登録する' }).click()
    await page.waitForURL(/\/events\/c[a-z0-9]{20,}$/)
    const original = page.url()

    await page.getByRole('link', { name: 'この予定をもとに登録' }).click()
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await expect(page.getByLabel('場所', { exact: true })).toHaveValue('ライブハウス梅田')
    await expect(page.getByLabel('内容')).toHaveValue('集合は30分前です')
    await expect(page.getByLabel('曲名')).toHaveValue('春の歌')
    await expect(page.getByLabel('日時')).toHaveValue('')
    await page.getByLabel('日時').fill('2031-07-19T18:00')
    await page.getByLabel('場所', { exact: true }).fill('ライブハウス難波')
    await pressByKey(page.getByRole('button', { name: '登録する' }))
    await page.waitForURL((url) => /\/events\/c[a-z0-9]{20,}$/.test(url.pathname) && url.href !== original)
    await expect(page.getByText('2031年7月19日(土) 18:00').first()).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: '地図' })).toHaveAttribute('href', new RegExp(encodeURIComponent('ライブハウス難波')))
    await page.goto(original)
    await expect(page.getByText('2031年6月21日(土) 18:00').first()).toBeVisible()
  })

  test('課題曲の動画を自動で探せないときは、YouTube の検索結果へのリンクが出る', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    await page.getByLabel('曲名').fill('春の歌')
    await page.getByRole('button', { name: '曲名で探す' }).click()
    await expect(page.getByRole('link', { name: 'YouTube の検索結果' })).toHaveAttribute('href', `https://www.youtube.com/results?search_query=${encodeURIComponent('春の歌')}`)
  })

  test('課題曲でも、曲名の候補を押すと、曲名と動画が入る。探している間は登録できず、打ち直すと探すのをやめる', async ({ page }) => {
    let found = () => {}
    const waiting = new Promise<void>((resolve) => (found = resolve))
    await page.route('**/api/youtube/search?**', async (route) => {
      await waiting
      await route.fulfill({ json: { videos: [{ url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', title: '夜明けのコード 公式', channel: '見本の三人組' }] } }).catch(() => {})
    })
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    await page.getByLabel('題名').fill(uniqueTitle('課題曲の候補'))
    await page.getByLabel('日時').fill('2031-06-21T18:00')
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: '課題曲を追加' }).click()
    const second = page.getByRole('group', { name: '課題曲 2' })
    await second.getByLabel('曲名').pressSequentially('よあけ')
    await second.getByRole('option').click()
    await expect(second.getByLabel('曲名')).toHaveValue('夜明けのコード')
    // 動画の無いまま登録してしまわない
    await page.getByRole('button', { name: '登録する' }).click()
    expect(await second.getByLabel('YouTube の URL').evaluate((input: HTMLInputElement) => input.validationMessage)).toContain('動画を検索中')
    // 別の曲に打ち直したら、前の曲の動画は、あとから届いても入れない
    const ended = Promise.any(['requestfailed' as const, 'requestfinished' as const].map((event) => page.waitForEvent(event as 'requestfailed', (request) => request.url().includes('/api/youtube/search'))))
    await second.getByLabel('曲名').fill('別の曲')
    await expect(second.getByRole('button', { name: '曲名で探す' })).toBeEnabled()
    found()
    await ended
    await expect(second.getByLabel('YouTube の URL')).toHaveValue('')

    await second.getByLabel('曲名').fill('')
    await second.getByLabel('曲名').pressSequentially('よあけ')
    await second.getByRole('option').click()
    await expect(second.getByLabel('YouTube の URL')).toHaveValue('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
    await expect(second.getByLabel('入れた動画')).toHaveValue('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
    await expect(page.getByRole('group', { name: '課題曲 1' }).getByLabel('YouTube の URL')).toHaveValue('')
    await expect(page).toHaveURL('/events/new')
  })

  test('課題曲を探せないときの知らせは、押した曲のところに出る', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '課題曲を追加' }).click()
    const third = page.getByRole('group', { name: '課題曲 3' })
    // 押すボタンが画面の下の端にあると、その下に出る知らせは画面の外になる
    await third.getByRole('button', { name: '曲名で探す' }).evaluate((button) => button.scrollIntoView({ block: 'end' }))
    await third.getByRole('button', { name: '曲名で探す' }).click()
    await expect(third.getByRole('alert')).toHaveText('先に曲名を入力してください。')
    await expect(third.getByRole('alert')).toBeInViewport({ ratio: 1 })
  })

  test('課題曲の担当の名前が、スマホでも読める幅で入れられる', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await loginAsAdminRole(page)
    await page.goto('/events/new')
    await page.getByRole('button', { name: '課題曲を追加' }).click()
    await page.getByRole('button', { name: '担当を追加' }).click()
    const box = await page.getByLabel('課題曲 1 の担当 1 の名前').boundingBox()
    expect(box!.width).toBeGreaterThan(140)
  })

  test('同じ日に予定が2つあると、カレンダーからその月の一覧へ行ける', async ({ page }) => {
    const title = uniqueTitle('同じ日')
    await loginAsAdminRole(page)
    // 見本の予定と重ならないように、今月の1日に置く
    const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString()
    for (const [name, time] of [['昼', '13:00'], ['夜', '19:00']]) await createActivity(page, `${title} ${name}`, `${today.slice(0, 7)}-01T${time}`)
    await page.locator('.calendar').getByRole('link', { name: '1', exact: true }).click()
    await expect(page).toHaveURL(`/schedule?month=${today.slice(0, 7)}`)
    // 月の1日に流すと、きょうの予定としてサイドバーにも出る。見るのは、本文の一覧
    const main = page.getByRole('main')
    await expect(main.getByRole('link', { name: `${title} 昼` })).toBeVisible()
    await expect(main.getByRole('link', { name: `${title} 夜` })).toBeVisible()
  })

  test('月ごとの予定を見ている間は、サイドバーのカレンダーも、その月を出す', async ({ page }) => {
    const title = uniqueTitle('先の月')
    await loginAsAdminRole(page)
    // サイドバーが読んである3か月より先の月。その月の15日に予定を置く
    const now = new Date(Date.now() + 9 * 60 * 60 * 1000)
    const monthOf = (ahead: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + ahead, 1)).toISOString().slice(0, 7)
    const label = (month: string) => `${Number(month.slice(0, 4))}年${Number(month.slice(5))}月`
    const [thisMonth, far, next] = [monthOf(0), monthOf(5), monthOf(6)]
    await createActivity(page, title, `${far}-15T19:00`)
    const calendar = page.locator('.calendar')
    await page.goto(`/schedule?month=${far}`)
    await expect(page.getByRole('heading', { level: 1, name: `${label(far)}の予定` })).toBeVisible()
    await expect(calendar.locator('caption')).toContainText(label(far))
    // 予定のある日は、3か月より先の月でも押せる
    await expect(calendar.getByRole('link', { name: '15', exact: true })).toBeVisible()
    // » は、見ている月から進む
    await calendar.getByRole('link', { name: '次の月' }).click()
    await expect(page).toHaveURL(`/schedule?month=${next}`)
    await expect(page.getByRole('heading', { level: 1, name: `${label(next)}の予定` })).toBeVisible()
    await expect(calendar.locator('caption')).toContainText(label(next))
    await calendar.getByRole('link', { name: '前の月' }).click()
    await expect(page).toHaveURL(`/schedule?month=${far}`)
    // 予定のページへ（同じ日にほかの予定があると、カレンダーの日付は月の一覧に行くので、一覧の題名から開く）
    await page.getByRole('link', { name: title }).click()
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    // ほかのページでは、今月に戻る
    await expect(calendar.locator('caption')).toContainText(label(thisMonth))
    // month が2つある URL は、本文が今月になる。カレンダーも、本文と同じ月を出す
    await page.goto(`/schedule?month=${far}&month=${next}`)
    await expect(page.getByRole('heading', { level: 1, name: `${label(thisMonth)}の予定` })).toBeVisible()
    await expect(calendar.locator('caption')).toContainText(label(thisMonth))
  })

  test('題名の欄で Enter を押しても、登録されない', async ({ page }) => {
    const title = uniqueTitle('Enter')
    await loginAsAdminRole(page)
    await page.goto('/activity-schedules/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('日時').fill('2031-05-10T19:00')
    await page.getByLabel('題名').press('Enter')
    await expect(page.getByRole('button', { name: '登録する' })).toBeEnabled()
    await page.goto('/schedule?month=2031-05')
    await expect(page.getByRole('link', { name: title })).toHaveCount(0)
  })

  test('コメントを書ける。消せるのは本人と管理者だけ', async ({ page, browser }) => {
    const title = uniqueTitle('コメント')
    await loginAsAdminRole(page)
    const scheduleUrl = await createActivity(page, title, '2031-03-22T19:00')

    const member = await newPageAs(browser, 'member')
    await member.goto(scheduleUrl)
    await member.getByLabel('コメントを書く').fill('少し遅れます')
    await member.getByRole('button', { name: 'コメントする' }).click()
    await expect(member.getByRole('heading', { name: 'コメント (1)' })).toBeVisible()
    await expect(member.getByText('少し遅れます')).toBeVisible()

    const other = await newPageAs(browser, 'member2')
    await other.goto(scheduleUrl)
    await expect(other.getByText('少し遅れます')).toBeVisible()
    await expect(other.getByRole('button', { name: /のコメントを削除$/ })).toHaveCount(0)
    await other.context().close()
    await pressAndAgree(member.getByRole('button', { name: `${E2E_USERS.member.name}のコメントを削除` }))
    await expect(member.getByRole('heading', { name: 'コメント (0)' })).toBeVisible()
    await member.context().close()
  })
})

test.describe('開催後の活動報告', () => {
  test('終わった予定から、参加者を取り込んだ下書きができ、公開すると予定とつながる', async ({ page, browser }) => {
    const title = uniqueTitle('報告づくり')
    await loginAsAdminRole(page)
    const scheduleUrl = await createActivity(page, title, '2031-04-05T19:00')

    // メンバーが「参加」と答える
    const member = await newPageAs(browser, 'member')
    await member.goto(scheduleUrl)
    await member.getByRole('group', { name: `${title}の出欠` }).getByRole('button', { name: /^○/ }).click()
    await expect(member.getByRole('group', { name: `${title}の出欠` }).getByRole('button', { pressed: true })).toHaveText(/参加/)
    await member.context().close()

    // 同じ日の、次のライブ
    await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.siteAdmin.email }, select: { id: true } })
      await prisma.event.create({ data: { title: `${title} のライブ`, date: new Date('2026-11-07T00:00:00Z'), songs: JSON.stringify([{ title: '朝の歌', sheetUrl: '', youtubeUrl: '', parts: [] }]), userId } })
    })

    // 予定を過去の日付に変える（開催が終わった状態にする）
    await page.goto(`${scheduleUrl}/edit`)
    await page.getByLabel('日時').fill('2026-11-07T19:00')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page.getByText('2026年11月7日(土) 19:00').first()).toBeVisible()

    // 「報告を書く」から、内容が入った状態の作成画面が開く
    await page.getByRole('link', { name: /報告を書く/ }).first().click()
    await expect(page).toHaveURL(/\/activity-schedules\/c[a-z0-9]+\/report$/)
    await expect(page.getByLabel('題名')).toHaveValue(`11月7日 ${title} 活動報告`)
    // 本文には見出しがあり、日時と、参加した人の名前と、次のライブの課題曲が入っている
    await expect(page.getByText('曲は次のライブの課題曲です。合わせていない曲は消してください。')).toBeVisible()
    const body = page.getByLabel('本文')
    await expect(body).toHaveValue(new RegExp(`📅 日時: 2026年11月7日\\(土\\) 19:00\n[^]*👥 参加メンバー\n  ${E2E_USERS.member.name}\n[^]*🎵 練習した曲\n1. 朝の歌\n[^]*📝 当日の様子\n[^]*💭 次回に向けて\n`))
    await expect(page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true })).toBeChecked()
    const other = page.getByRole('checkbox', { name: E2E_USERS.member2.name, exact: true })
    await expect(other).not.toBeChecked()

    // 参加メンバーのチェックを変えると、すぐ下の本文の名前も変わる。手で書いた文と、手で足した人は残る
    await expect(page.getByRole('rowheader')).toHaveText([/^題名/, '参加メンバー', '本文', '写真', '動画', 'YouTube の URL'])
    await body.fill((await body.inputValue()).replace(E2E_USERS.member.name, `${E2E_USERS.member.name}　見学の人`).replace('📝 当日の様子\n', '📝 当日の様子\nサビがそろいました。') + '次は通しで合わせます。')
    await other.check()
    await expect(body).toHaveValue(new RegExp(`  ${E2E_USERS.member.name}　${E2E_USERS.member2.name}\n  見学の人\n[^]*サビがそろいました。\n[^]*💭 次回に向けて\n次は通しで合わせます。$`))
    await page.getByRole('button', { name: 'すべて外す' }).click()
    await expect(body).toHaveValue(/👥 参加メンバー\n {2}見学の人\n/)
    await page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true }).check()
    await expect(body).toHaveValue(new RegExp(`  見学の人　${E2E_USERS.member.name}\n`))

    // まず下書き保存 → 予定の側は「下書きを編集」になる
    await page.getByRole('button', { name: '下書き保存' }).click()
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    await expect(page.getByText('管理者にだけ表示')).toBeVisible()
    const postUrl = page.url()

    // 下書きは、未ログインの人には見えない
    const guest = await (await browser.newContext()).newPage()
    expect((await guest.goto(postUrl))?.status()).toBe(404)

    // 下書きがあるのに、もう一度「報告を書く」の画面を開いても、2つ目は書かせず、下書きの編集画面へ送る
    await page.goto(`${scheduleUrl}/report`)
    await expect(page).toHaveURL(`${postUrl}/edit`)
    await page.goto(postUrl)

    // 公開する
    await page.getByRole('link', { name: '編集して公開する' }).click()
    await pressAndAgree(page.getByRole('button', { name: '公開する' }))
    await page.waitForURL(postUrl)
    await expect(page.getByText('管理者にだけ表示')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: `11月7日 ${title} 活動報告` })).toBeVisible()
    await expect(page.getByText('サビがそろいました。')).toBeVisible()

    // 公開したあとに「報告を書く」の画面を開くと、公開した報告へ送る
    await page.goto(`${scheduleUrl}/report`)
    await expect(page).toHaveURL(postUrl)

    // 公開後は、未ログインでも読める。予定からも報告へたどれる
    expect((await guest.goto(postUrl))?.status()).toBe(200)
    await guest.context().close()
    await page.goto(scheduleUrl)
    await page.getByRole('link', { name: /活動報告を読む/ }).first().click()
    await expect(page).toHaveURL(postUrl)
  })
})
