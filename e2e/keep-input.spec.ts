import { expect, type Page } from '@playwright/test'
import { addDays, formatWallClock, instantToWallClock, startOfDay } from '@/lib/wallclock'
import { withDatabase } from './database'
import { askBox, booking, clearButton, clearTime, escapeRegExp, holdScripts, loginAsAdminRole, loginAsMember, loginAsNewMember, logOut, pressAndAgree, pressByKey, tapAt, uniqueTitle, waitReady } from './helpers'
import { test } from './test'
import { E2E_USERS } from './users'

const inDays = (days: number) => addDays(instantToWallClock(new Date()), days)
const NOTICE = '入力の続きです。'
const notice = (page: Page) => page.getByRole('status').filter({ hasText: NOTICE })

/** 端末に残っている、入力の続き */
const kept = (page: Page): Promise<string[]> => page.evaluate(() => Object.entries(localStorage).flatMap(([key, value]) => (key.startsWith('bold-input:') ? [value] : [])))

/** 端末に残っている、入力の続きの名前 */
const keptNames = (page: Page): Promise<string[]> => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('bold-input:')))

/** 手が止まってから少しあとに残る。text が残るのを待ってから、画面を読み直す（スマホが裏で画面を閉じたときと同じ） */
async function reloadAfterKept(page: Page, text: string): Promise<void> {
  await expect.poll(async () => (await kept(page)).join()).toContain(text)
  await page.reload()
}

async function seedPoll(title: string): Promise<{ id: string; url: string; answerUrl: string; days: string[] }> {
  const dates = [10, 17].map(inDays)
  const poll = await withDatabase((prisma) =>
    prisma.poll.create({ data: { title, kind: 'activity', shareKey: title.replace(/[^a-z0-9]/g, ''), options: { create: dates.map((startsAt) => ({ startsAt })) } }, select: { id: true, shareKey: true } }),
  )
  return { id: poll.id, url: `/polls/${poll.id}`, answerUrl: `/answer/${poll.shareKey}`, days: dates.map((date) => formatWallClock(date, 'shortDate')) }
}
const seedEvent = (title: string) => withDatabase((prisma) => prisma.event.create({ data: { title, content: '', date: inDays(20) }, select: { id: true } }))
/** 候補の n 番目の日への答え */
const answer = (page: Page, n: number, mark: '参加' | '未定' | '不参加') => page.locator('.answer-list').getByRole('listitem').nth(n).getByRole('radio', { name: mark, exact: true })

test.describe('入力の途中で画面が読み直されても、続きから入れられる', () => {
  test('日程調整を作る: 増やした候補も戻る。作成したら、次は空で始まる', async ({ page }) => {
    const title = uniqueTitle('続きから作る')
    await loginAsAdminRole(page)
    await page.goto('/polls/new')
    await page.getByRole('textbox', { name: '題名' }).fill(title)
    await page.getByRole('radio', { name: 'ほか', exact: true }).check()
    await page.getByLabel('1つ目の時間の始まり').fill('13:00')
    await page.getByLabel('1つ目の時間の終わり').fill('17:00')
    const calendar = page.locator('.day-picker')
    const day = calendar.getByRole('button', { name: formatWallClock(inDays(10), 'shortDate') })
    if ((await day.count()) === 0) await page.getByRole('button', { name: '次の月' }).click()
    await day.click()
    await page.getByRole('group', { name: '懇親会' }).or(page.getByRole('radiogroup', { name: '懇親会' })).getByRole('radio', { name: 'あり' }).check()
    await reloadAfterKept(page, '"afterParty"')

    await expect(notice(page)).toBeVisible()
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue(title)
    const rows = page.locator('.candidates-list').getByRole('listitem')
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('13:00〜17:00')
    await expect(page.getByLabel('1つ目の時間の始まり')).toHaveValue('13:00')
    // 選んでいた時間のまま、続けて日を押せる
    await expect(day).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    await expect(page.getByText('懇親会: あり')).toBeVisible()
    await expect(page.locator('.board-table tbody')).toContainText('13:00〜17:00')
    expect(await kept(page)).toEqual([])

    await page.goto('/polls/new')
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue('')
    await expect(rows).toHaveCount(0)
    await expect(notice(page)).toHaveCount(0)
  })

  test('「最初から入れる」で、増やした候補も空に戻る', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/polls/new')
    await page.getByRole('textbox', { name: '題名' }).fill('消す日程調整')
    await page.getByRole('radio', { name: 'ほか', exact: true }).check()
    await page.getByLabel('1つ目の時間の始まり').fill('13:00')
    await page.getByLabel('1つ目の時間の終わり').fill('17:00')
    await page.getByRole('button', { name: '次の月' }).click()
    await page.locator('.day-picker').getByRole('button', { name: /^\d+月10日/ }).click()
    const rows = page.locator('.candidates-list').getByRole('listitem')
    await expect(rows).toHaveCount(1)
    await reloadAfterKept(page, '消す日程調整')
    await expect(rows).toHaveCount(1)
    await pressAndAgree(page.getByRole('button', { name: '最初から入れる' }))
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue('')
    await expect(rows).toHaveCount(0)
    await expect(notice(page)).toHaveCount(0)
    expect(await kept(page)).toEqual([])
  })

  test('スタジオの「ここにする」で入れた場所は、地図も一緒に戻る。準備の前に打ち直した場所には、前の地図を付けない', async ({ page }) => {
    const { url } = await seedPoll(uniqueTitle('続きから選ぶスタジオ'))
    const [studio, mapUrl] = ['ベースオントップ アメ村店', `https://maps.app.goo.gl/${uniqueTitle('').replace(/[^a-z0-9]/g, '')}`]
    // 前に、地図を付けて使ったことのある店
    await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title: uniqueTitle('前に使った店'), content: '', date: inDays(-5), location: studio, locationUrl: mapUrl } }))
    await loginAsAdminRole(page)
    await page.goto(`${url}/decide`)
    const store = page.getByRole('list', { name: 'いつもの店' }).getByRole('listitem').filter({ hasText: studio })
    const [place, map] = [page.getByLabel('場所', { exact: true }), page.locator('input[name="locationUrl"]')]
    await waitReady(store.getByRole('button', { name: 'ここにする' }))
    await store.getByRole('button', { name: 'ここにする' }).click()
    await expect(map).toHaveValue(mapUrl)
    // 予約してから戻ってくる人もいる
    await booking(page).getByRole('radio', { name: 'これから' }).check()
    await reloadAfterKept(page, '"booking"')
    await expect(notice(page)).toBeVisible()
    await expect(place).toHaveValue(studio)
    await expect(map).toHaveValue(mapUrl)
    await expect(booking(page).getByRole('radio', { name: 'これから' })).toBeChecked()
    await expect(store.getByRole('button', { name: 'ここにした' })).toBeVisible()

    const release = await holdScripts(page)
    await page.goto(`${url}/decide`, { waitUntil: 'commit' })
    await place.fill('別のスタジオ')
    await release(page.getByRole('button', { name: 'この日程に決める' }))
    await expect(place).toHaveValue('別のスタジオ')
    await expect(map).toHaveValue('')
  })

  test('動画に付ける曲が戻る。「やめる」で消える', async ({ page }) => {
    const [song, start] = [uniqueTitle('続きの動画の曲'), '4:30']
    const { id } = await withDatabase(async (prisma) => {
      const songs = JSON.stringify([{ title: song, sheetUrl: '', youtubeUrl: '', parts: [] }])
      const event = await prisma.event.create({ data: { title: uniqueTitle('続きから付けるライブ'), content: '', date: inDays(-20), songs }, select: { id: true } })
      const user = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
      return prisma.post.create({ data: { title: uniqueTitle('続きから付ける報告'), content: '', status: 'published', userId: user.id, eventId: event.id, youtubeUrls: ['https://youtu.be/aqz-KE-bpKQ'] }, select: { id: true } })
    })
    await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '' }))
    await loginAsAdminRole(page)
    await page.goto(`/posts/${id}`)
    const field = page.getByLabel(`「${song}」の始まり`)
    const change = async () => {
      await page.getByRole('button', { name: '動画に曲を付ける' }).click()
      await page.getByRole('button', { name: song, exact: true }).click()
      await field.fill(start)
      await expect.poll(async () => (await kept(page)).join()).toContain(start)
    }
    await change()
    await page.reload()
    await expect(notice(page)).toBeVisible()
    await expect(field).toHaveValue(start)
    await page.getByRole('button', { name: 'やめる' }).click()
    await expect(field).toHaveCount(0)
    await expect(notice(page)).toHaveCount(0)
    await expect.poll(() => kept(page)).toEqual([])
    await page.reload()
    await expect(page.getByRole('button', { name: '動画に曲を付ける' })).toBeVisible()
    await expect(notice(page)).toHaveCount(0)

    await change()
    await page.reload()
    await expect(field).toHaveValue(start)
    await page.getByRole('button', { name: '曲を保存' }).click()
    await expect(page.getByRole('button', { name: `▶ ${start} ${song}` })).toBeVisible()
    await expect(notice(page)).toHaveCount(0)
    await expect.poll(() => kept(page)).toEqual([])

    // 離れている間に、ほかの人が曲を変えた
    await page.getByRole('button', { name: '動画の曲を直す' }).click()
    await field.fill('5:55')
    await expect.poll(async () => (await kept(page)).join()).toContain('5:55')
    await withDatabase((prisma) => prisma.postSong.updateMany({ where: { postId: id }, data: { startSeconds: 60 } }))
    await page.reload()
    await expect(page.getByRole('button', { name: `▶ 1:00 ${song}` })).toBeVisible()
    await waitReady(page.getByRole('button', { name: '動画の曲を直す' }))
    await expect(field).toHaveCount(0)
    await expect(notice(page)).toHaveCount(0)
  })

  test('予定を直す: 消した終わりの時刻は、空のまま戻って、そのまま更新できる', async ({ page }) => {
    await loginAsNewMember(page, 'admin')
    const date = startOfDay(inDays(10))
    const { id } = await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title: uniqueTitle('続きから直す'), content: '', date, endsAt: new Date(date.getTime() + 17 * 3_600_000) }, select: { id: true } }))
    await page.goto(`/activity-schedules/${id}/edit`)
    const end = page.getByLabel('終わりの時刻')
    await expect(end).toHaveValue('17:00')
    await clearTime(end)
    await reloadAfterKept(page, '"endTime"')
    await expect(notice(page)).toBeVisible()
    await expect(end).toHaveValue('')
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(`/activity-schedules/${id}`)
    await expect.poll(() => withDatabase((prisma) => prisma.activitySchedule.findUnique({ where: { id }, select: { endsAt: true } }))).toEqual({ endsAt: null })
  })

  test('日程調整を直す: 「消す」で消した締切は、空のまま戻り、「消す」も出ない。「元に戻す」で、締切と「消す」が戻る', async ({ page }) => {
    const { id, url } = await seedPoll(uniqueTitle('続きから締切を消す'))
    await withDatabase((prisma) => prisma.poll.update({ where: { id }, data: { deadline: inDays(5) } }))
    await loginAsNewMember(page, 'admin')
    const reminder = page.getByText('締切の前日の18時台にメールが届きます')
    await page.goto(url)
    await expect(reminder).toBeVisible()
    await page.goto(`${url}/edit`)
    const field = page.getByLabel('回答の締切')
    const clear = clearButton(page, '締切')
    const saved = await field.inputValue()
    expect(saved).toMatch(/^\d{4}-\d\d-\d\d$/)
    await waitReady(clear)
    await clear.click()
    await reloadAfterKept(page, '"deadline"')
    await expect(notice(page)).toBeVisible()
    await expect(field).toHaveValue('')
    await expect(clear).toHaveCount(0)
    await pressAndAgree(page.getByRole('button', { name: '元に戻す' }))
    await expect(field).toHaveValue(saved)
    await clear.click()
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(url)
    await expect(reminder).toHaveCount(0)
    await expect.poll(() => withDatabase((prisma) => prisma.poll.findUnique({ where: { id }, select: { deadline: true } }))).toEqual({ deadline: null })
  })

  test('日程を決める: 選んだ日時と場所が戻る。「元に戻す」と「キャンセル」で消える', async ({ page }) => {
    const { url, days } = await seedPoll(uniqueTitle('続きから決める'))
    await loginAsAdminRole(page)
    await page.goto(`${url}/decide`)
    await expect(page.getByRole('radio', { name: days[0] })).toBeChecked()
    const place = page.getByLabel('場所', { exact: true })
    const change = async () => {
      await page.getByRole('radio', { name: days[1] }).check()
      await place.fill('スタジオ続き')
    }
    await change()
    await reloadAfterKept(page, 'スタジオ続き')
    await expect(notice(page)).toBeVisible()
    await expect(page.getByRole('radio', { name: days[1] })).toBeChecked()
    await expect(place).toHaveValue('スタジオ続き')

    await pressAndAgree(page.getByRole('button', { name: '元に戻す' }))
    await expect(place).toHaveValue('')
    await expect(page.getByRole('radio', { name: days[0] })).toBeChecked()
    await expect(notice(page)).toHaveCount(0)
    expect(await kept(page)).toEqual([])

    // 何も変えていなければ、「キャンセル」は確かめずに戻る
    await page.getByRole('link', { name: 'キャンセル' }).click()
    await page.waitForURL(url)
    await page.goto(`${url}/decide`)
    await expect(page.getByRole('radio', { name: days[0] })).toBeChecked()

    // サイトの中のほかのページへ移っただけなら残る。「キャンセル」では残らない
    await change()
    await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: '日程調整' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '日程調整' })).toBeVisible()
    await page.goBack()
    await expect(notice(page)).toBeVisible()
    await expect(place).toHaveValue('スタジオ続き')
    // 変えた欄があるので、消す前に確かめる。やめれば、画面も続きも残る
    const cancel = page.getByRole('link', { name: 'キャンセル' })
    await cancel.click()
    await pressByKey(askBox(page).getByRole('button', { name: '書き続ける' }))
    await expect(place).toHaveValue('スタジオ続き')
    expect(await kept(page)).not.toEqual([])
    // 「キャンセル」を続けて2回押して、2回目が「消して戻る」に当たっても、消さない
    const start = await page.evaluate(() => performance.now())
    await tapAt(cancel, start)
    const discard = askBox(page).getByRole('button', { name: '消して戻る' })
    await tapAt(discard, start + 300)
    await expect(discard).toBeVisible()
    await tapAt(discard, start + 20_000)
    await page.waitForURL(url)
    expect(await kept(page)).toEqual([])
  })

  test('日程を決める: 離れている間に、いちばん集まれる日が変わっても、選んでいた日のまま。選び直すと、空きも変わる', async ({ page }) => {
    const { id, url, days } = await seedPoll(uniqueTitle('続きの日'))
    await loginAsAdminRole(page)
    await page.goto(`${url}/decide`)
    const day = (n: number) => page.getByRole('radio', { name: days[n] })
    const openings = (n: number) => page.getByText(new RegExp(`^${escapeRegExp(days[n])}.* の空き$`))
    await expect(day(0)).toBeChecked()
    await expect(openings(0)).toBeVisible()
    await page.getByLabel('場所', { exact: true }).fill('スタジオ続き')
    await expect.poll(async () => (await kept(page)).join()).toContain('スタジオ続き')
    await withDatabase(async (prisma) => {
      const [, second] = await prisma.pollOption.findMany({ where: { pollId: id }, orderBy: { startsAt: 'asc' }, select: { id: true } })
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.member.email }, select: { id: true } })
      await prisma.pollResponse.create({ data: { pollId: id, userId, answers: { create: [{ optionId: second.id, value: 'yes' }] } } })
    })
    await page.reload()
    await expect(notice(page)).toBeVisible()
    await expect(day(0)).toBeChecked()
    await expect(openings(0)).toBeVisible()
    await day(1).check()
    await expect(openings(1)).toBeVisible()
    await day(0).check()
    await expect(openings(0)).toBeVisible()
  })

  test('出欠に答える: ログインした人も、していない人も、選んだ ○△× が戻る。送ると消える', async ({ page, browser }) => {
    const { url, answerUrl } = await seedPoll(uniqueTitle('続きから答える'))
    const guest = await (await browser.newContext()).newPage()
    await loginAsNewMember(page)
    for (const [person, path] of [[page, url], [guest, answerUrl]] as const) {
      await person.goto(path)
      if (person === guest) await person.getByLabel('名前').fill('続きの山田')
      await answer(person, 0, '参加').check({ force: true })
      await person.getByLabel('コメント').fill('少し遅れます')
      // 回答用の URL の鍵を、端末に残さない
      await expect.poll(async () => (await keptNames(person)).length).toBe(1)
      expect((await keptNames(person)).join()).not.toContain(answerUrl.split('/').at(-1))
      await reloadAfterKept(person, '少し遅れます')
      await expect(notice(person)).toContainText('まだ送っていません。')
      await expect(answer(person, 0, '参加')).toBeChecked()
      await expect(answer(person, 1, '不参加')).toBeChecked()
      await person.getByRole('button', { name: '入力する', exact: true }).click()
      await expect(person.getByText('少し遅れます')).toBeVisible()
      await expect(notice(person)).toHaveCount(0)
      expect(await kept(person)).toEqual([])
    }
    await guest.context().close()
  })

  test('ライブの課題曲と担当が戻る。ほかの人が先に保存していたら、続きは使わない', async ({ page }) => {
    const { id } = await seedEvent(uniqueTitle('続きから直すライブ'))
    await loginAsAdminRole(page)
    await page.goto(`/events/${id}/edit`)
    const fill = async () => {
      await page.getByRole('button', { name: '課題曲を追加' }).click()
      await page.getByLabel('曲名', { exact: true }).fill('続きの曲')
      await page.getByRole('button', { name: '担当を追加' }).click()
      await page.getByRole('combobox', { name: '課題曲 1 の担当 1 の名前' }).selectOption(E2E_USERS.member.name)
      await expect.poll(async () => (await kept(page)).join()).toContain(E2E_USERS.member.name)
    }
    await fill()
    await page.reload()
    await expect(notice(page)).toBeVisible()
    await expect(page.getByLabel('曲名', { exact: true })).toHaveValue('続きの曲')
    await expect(page.getByRole('combobox', { name: '課題曲 1 の担当 1 の名前' })).toHaveValue(E2E_USERS.member.name)
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(`/events/${id}`)
    await expect(page.getByRole('main').getByText('続きの曲').first()).toBeVisible()
    expect(await kept(page)).toEqual([])

    await page.goto(`/events/${id}/edit`)
    await page.getByLabel('内容').fill('古い画面の続き')
    await expect.poll(async () => (await kept(page)).join()).toContain('古い画面の続き')
    await withDatabase((prisma) => prisma.event.update({ where: { id }, data: { content: 'ほかの人が直した内容' } }))
    await page.reload()
    await waitReady(page.getByRole('button', { name: '更新する' }))
    await expect(page.getByLabel('内容')).toHaveValue('ほかの人が直した内容')
    await expect(notice(page)).toHaveCount(0)
    await expect.poll(() => kept(page)).toEqual([])
  })

  test('出欠のまとめ入れ: 閉じた中も開いて戻る。その間に本人が答えた分には入れない', async ({ page }) => {
    const title = uniqueTitle('続きから入れる出欠')
    const { id } = await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title, content: '', date: inDays(12) }, select: { id: true } }))
    await loginAsAdminRole(page)
    await page.goto(`/activity-schedules/${id}`)
    await page.getByText('ほかの人の出欠を入れる').click()
    const choice = (name: string, mark: string) => page.getByRole('radiogroup', { name: `${name} の出欠` }).getByRole('radio', { name: mark, exact: true })
    await choice(E2E_USERS.member.name, '参加').check({ force: true })
    await choice(E2E_USERS.siteAdmin.name, '参加').check({ force: true })
    await expect.poll(async () => (await kept(page)).join().split('=yes').length).toBe(3)
    await withDatabase(async (prisma) => {
      const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.member.email }, select: { id: true } })
      await prisma.activityParticipant.create({ data: { activityScheduleId: id, userId, status: 'no' } })
    })
    await page.reload()
    await expect(notice(page)).toBeVisible()
    await expect(choice(E2E_USERS.siteAdmin.name, '参加')).toBeChecked()
    await expect(choice(E2E_USERS.member.name, '不参加')).toBeChecked()
  })

  test('曲の票・集金・プロフィールが戻る', async ({ page }) => {
    const song = uniqueTitle('続きの票')
    const { id } = await withDatabase((prisma) => prisma.songPoll.create({ data: { title: uniqueTitle('続きの投票'), candidates: { create: { title: song } } }, select: { id: true } }))
    const user = await loginAsNewMember(page, 'admin')
    await page.goto(`/songs/${id}`)
    const vote = page.getByRole('radiogroup', { name: `${song} への票` }).getByRole('radio', { name: '◎' })
    await vote.check({ force: true })
    await expect.poll(async () => (await kept(page)).join()).toContain('=best')
    // 担当は別に送るフォームなので、送っても、票の続きは消えない
    await page.getByRole('button', { name: `${song} の担当と投票した人` }).click()
    await page.getByLabel('楽器').selectOption('bass')
    await page.getByRole('button', { name: '担当に入れる' }).click()
    await expect(page.getByRole('button', { name: `${song} の担当と投票した人` })).toContainText('担当1')
    await page.reload()
    await expect(notice(page)).toBeVisible()
    await expect(vote).toBeChecked()
    await expect(page.getByText('未保存')).toBeVisible()
    await page.getByRole('button', { name: '投票を保存' }).click()
    await expect(page.getByText('投票を保存しました')).toBeVisible()
    await expect(notice(page)).toHaveCount(0)
    expect(await kept(page)).toEqual([])

    await page.goto('/fees/new')
    await page.getByRole('textbox', { name: '題名' }).fill('続きの集金')
    await page.getByRole('checkbox', { name: user.name, exact: true }).check()
    await page.getByLabel(`${user.name} の金額`, { exact: true }).fill('700')
    await page.getByLabel('登録していない人').fill('山田\n鈴木 1500')
    await reloadAfterKept(page, '鈴木 1500')
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue('続きの集金')
    await expect(page.getByLabel(`${user.name} の金額`, { exact: true })).toHaveValue('700')
    await expect(page.getByLabel('登録していない人')).toHaveValue('山田\n鈴木 1500')
    // もとにした予定が違うページには出ない
    await page.goto('/fees/new?from=activity:none')
    await waitReady(page.getByRole('button', { name: '作成する' }))
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue('')

    await page.goto('/profile')
    await page.getByLabel('自己紹介').fill('続きの自己紹介')
    await reloadAfterKept(page, '続きの自己紹介')
    await expect(page.getByLabel('自己紹介')).toHaveValue('続きの自己紹介')
    await page.getByRole('button', { name: '保存する' }).click()
    await expect(page.getByText('保存しました。')).toBeVisible()
    await expect(page.getByLabel('自己紹介')).toHaveValue('続きの自己紹介')
    await expect(notice(page)).toHaveCount(0)
  })

  test('曲の投票を作る: ライブと題名が戻る。ライブを選び直すと、題名も変わる。自分で書いた題名は変わらない', async ({ page }) => {
    const [first, second] = [uniqueTitle('続きのライブ1'), uniqueTitle('続きのライブ2')]
    const events = [await seedEvent(first), await seedEvent(second)]
    await loginAsAdminRole(page)
    await page.goto('/songs/new')
    const [event, title] = [page.getByLabel('ライブ', { exact: true }), page.getByRole('textbox', { name: '題名' })]
    await event.selectOption(events[0].id)
    await expect(title).toHaveValue(`${first}の曲`)
    await reloadAfterKept(page, events[0].id)
    await expect(notice(page)).toBeVisible()
    await expect(event).toHaveValue(events[0].id)
    await expect(title).toHaveValue(`${first}の曲`)
    await event.selectOption(events[1].id)
    await expect(title).toHaveValue(`${second}の曲`)
    await title.fill('自分で書いた題名')
    await reloadAfterKept(page, '自分で書いた題名')
    await event.selectOption(events[0].id)
    await expect(title).toHaveValue('自分で書いた題名')
  })

  test('曲を決める: 離れている間に票が増えても、選んでいた曲のまま', async ({ page }) => {
    const names = Array.from({ length: 6 }, (_, i) => uniqueTitle(`決める曲${i + 1}`))
    const poll = await withDatabase((prisma) =>
      prisma.songPoll.create({ data: { title: uniqueTitle('続きから決める投票'), candidates: { create: names.map((title, i) => ({ title, createdAt: new Date(Date.now() + i) })) } }, select: { id: true, candidates: { select: { id: true, title: true } } } }),
    )
    const vote = (name: string, email: string) =>
      withDatabase(async (prisma) => {
        const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })
        await prisma.songVote.create({ data: { candidateId: poll.candidates.find(({ title }) => title === name)!.id, userId, value: 'best' } })
      })
    for (const name of names.slice(0, 5)) await vote(name, E2E_USERS.member.email)
    const { id } = await seedEvent(uniqueTitle('決めた曲を入れるライブ'))
    await loginAsAdminRole(page)
    await page.goto(`/songs/${poll.id}/decide`)
    const song = (n: number) => page.getByRole('checkbox', { name: names[n] })
    await expect(song(4)).toBeChecked()
    await expect(song(5)).not.toBeChecked()
    await page.getByLabel('ライブ', { exact: true }).selectOption(id)
    await expect.poll(async () => (await kept(page)).join()).toContain(id)
    await vote(names[5], E2E_USERS.member.email)
    await vote(names[5], E2E_USERS.member2.email)
    await page.reload()
    await expect(notice(page)).toBeVisible()
    await expect(song(4)).toBeChecked()
    await expect(song(5)).not.toBeChecked()
    await expect(page.getByRole('status').filter({ hasText: '5曲' })).toBeVisible()
  })

  test('コメントと AI への頼みは、知らせを出さずに戻る。送ると消える', async ({ page }) => {
    const { id } = await seedEvent(uniqueTitle('続きのコメント'))
    await loginAsMember(page)
    await page.goto(`/events/${id}`)
    await page.getByLabel('コメントを書く').fill('続きのコメント')
    await reloadAfterKept(page, '続きのコメント')
    await expect(page.getByLabel('コメントを書く')).toHaveValue('続きのコメント')
    await expect(notice(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'コメントする' }).click()
    await expect(page.locator('#comments').getByRole('listitem').getByText('続きのコメント')).toBeVisible()
    await expect.poll(() => kept(page)).toEqual([])

    // 返事が届く前に、ほかのページへのリンクを押しても、送れた分は残らない（返事が届くと、画面がすぐ移る）
    let answer = () => {}
    const waiting = new Promise<void>((resolve) => (answer = resolve))
    await page.route(`**/events/${id}`, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      const response = await route.fetch()
      await waiting
      await route.fulfill({ response })
    })
    await page.getByLabel('コメントを書く').fill('返事を待たないコメント')
    await page.getByRole('button', { name: 'コメントする' }).click()
    await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ライブ' }).click()
    await expect.poll(async () => (await kept(page)).join()).toContain('返事を待たないコメント')
    answer()
    await page.waitForURL('/events')
    await expect.poll(() => kept(page)).toEqual([])

    await page.goto('/assistant')
    await page.getByLabel('頼みたいこと').fill('続きの頼み')
    await reloadAfterKept(page, '続きの頼み')
    await expect(page.getByLabel('頼みたいこと')).toHaveValue('続きの頼み')
    // 欄に戻った文を、そのまま頼める
    await page.getByRole('button', { name: '頼む', exact: true }).click()
    await expect(page.locator('.chat-user')).toContainText('続きの頼み')
    await expect.poll(() => kept(page)).toEqual([])

    await page.goto('/')
    await page.getByLabel('AIに頼みたいこと').fill('ホームの続き')
    await reloadAfterKept(page, 'ホームの続き')
    await expect(page.getByLabel('AIに頼みたいこと')).toHaveValue('ホームの続き')
    await page.getByRole('button', { name: 'AIに頼む', exact: true }).last().click()
    await expect(page.locator('.chat-user').last()).toContainText('ホームの続き')
    await expect.poll(() => kept(page)).toEqual([])
  })

  test('ほかの人が使うと消える。ログアウトでも、1日たっても消える', async ({ page }) => {
    await loginAsAdminRole(page)
    const write = async () => {
      await page.goto('/fees/new')
      await page.getByRole('textbox', { name: '題名' }).fill('見せない題名')
      await expect.poll(async () => (await kept(page)).join()).toContain('見せない題名')
    }
    await write()
    // ページを離れるときにも残すので、離れてから、残した日時を1日前にする
    await page.goto('/polls')
    await page.evaluate(() => {
      for (const [key, value] of Object.entries(localStorage)) if (key.startsWith('bold-input:')) localStorage.setItem(key, JSON.stringify({ ...JSON.parse(value), savedAt: Date.now() - 24 * 60 * 60 * 1000 }))
    })
    await page.goto('/fees/new')
    await waitReady(page.getByRole('button', { name: '作成する' }))
    await expect.poll(() => kept(page)).toEqual([])
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue('')

    await write()
    await logOut(page)
    expect(await kept(page)).toEqual([])

    // ログアウトせずに、同じ端末で別の人が開いた
    await loginAsAdminRole(page)
    await write()
    await page.context().clearCookies()
    await loginAsNewMember(page, 'admin')
    await page.goto('/fees/new')
    await waitReady(page.getByRole('button', { name: '作成する' }))
    await expect.poll(() => kept(page)).toEqual([])
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue('')
  })

  test('開いたままの画面で、ログインしている人が替わっても、前の人の書きかけを次の人の続きにしない', async ({ page }) => {
    const { id } = await seedEvent(uniqueTitle('人が替わるライブ'))
    const secret = '前の人の書きかけ'
    await loginAsAdminRole(page)
    await page.goto(`/events/${id}`)
    await page.getByLabel('コメントを書く').fill(secret)
    await expect.poll(async () => (await kept(page)).join()).toContain(secret)

    const other = await page.context().newPage()
    await page.context().clearCookies()
    const next = await loginAsNewMember(other, 'admin')
    // 開いたままの画面が、次の人の内容に変わる
    await page.getByRole('main').getByRole('group').getByRole('button', { name: '○ 参加' }).first().click()
    await expect(page.getByRole('main').getByRole('link', { name: next.name }).first()).toBeVisible()
    // 欄を押したときと、ページを離れるときに、残そうとする
    await page.getByLabel('コメントを書く').click()
    await page.goto('/guide')
    await page.goto(`/events/${id}`)
    await waitReady(page.getByRole('button', { name: 'コメントする' }))
    await expect.poll(() => kept(page)).toEqual([])
    await expect(page.getByLabel('コメントを書く')).toHaveValue('')
  })

  test('ログインする前から開いていたタブでトップへ移っても、ログインした人の続きは消えない', async ({ page }) => {
    const old = await page.context().newPage()
    await old.goto('/guide')
    await waitReady(old.getByRole('link', { name: 'BOLD 軽音', exact: true }))
    await loginAsAdminRole(page)
    await page.goto('/fees/new')
    await page.getByRole('textbox', { name: '題名' }).fill('書いている途中')
    await expect.poll(async () => (await kept(page)).join()).toContain('書いている途中')
    await old.getByRole('link', { name: 'BOLD 軽音', exact: true }).click()
    await old.waitForURL((url) => url.pathname === '/')
    await expect(old.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await page.getByLabel('説明').fill('そのあとに書いた分')
    await reloadAfterKept(page, 'そのあとに書いた分')
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue('書いている途中')
  })

  test('ログアウトのとき: ほかのタブで開いたままのフォームからも、画面の準備の前に押したときも、端末に残らない', async ({ page }) => {
    await loginAsAdminRole(page)
    const other = await page.context().newPage()
    const write = async () => {
      await other.goto('/fees/new')
      await other.getByLabel('題名').fill('見せない題名')
      await expect.poll(async () => (await kept(other)).join()).toContain('見せない題名')
    }
    await write()
    await logOut(page)
    // ページを離れるときにも残そうとする
    await other.goto('/guide')
    expect(await kept(page)).toEqual([])

    await loginAsAdminRole(page)
    await write()
    await other.close()
    const release = await holdScripts(page)
    await page.goto('/profile', { waitUntil: 'commit' })
    await page.getByRole('button', { name: 'ログアウト' }).click()
    // 止めているプログラムを待たないように、移り始めたところまで
    await page.waitForURL((url) => url.pathname === '/', { waitUntil: 'commit' })
    await release(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ログイン' }))
    await expect.poll(() => kept(page)).toEqual([])
  })

  test('画面の準備が終わる前に打った分は、続きで上書きしない', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/fees/new')
    await page.getByRole('textbox', { name: '題名' }).fill('前の題名')
    await page.getByLabel('説明').fill('前の説明')
    await expect.poll(async () => (await kept(page)).join()).toContain('前の説明')
    const release = await holdScripts(page)
    await page.goto('/fees/new', { waitUntil: 'commit' })
    await page.getByRole('textbox', { name: '題名' }).fill('いま打った題名')
    await release(page.getByRole('button', { name: '作成する' }))
    await expect(page.getByLabel('説明')).toHaveValue('前の説明')
    await expect(page.getByRole('textbox', { name: '題名' })).toHaveValue('いま打った題名')
  })

  test('画面の準備が終わる前に打った分は、もとの文のある欄と課題曲でも、続きで上書きしない', async ({ page }) => {
    const { id } = await seedEvent(uniqueTitle('続きより新しいライブ'))
    const songs = JSON.stringify([{ title: 'もとの曲', sheetUrl: '', youtubeUrl: '', parts: [] }])
    await withDatabase((prisma) => prisma.event.update({ where: { id }, data: { content: 'もとの内容', songs } }))
    await loginAsAdminRole(page)
    await page.goto(`/events/${id}/edit`)
    const [content, song] = [page.getByLabel('内容'), page.getByLabel('曲名', { exact: true })]
    await content.fill('前の内容')
    await song.fill('前の曲')
    await expect.poll(async () => (await kept(page)).join()).toContain('前の曲')
    const release = await holdScripts(page)
    await page.goto(`/events/${id}/edit`, { waitUntil: 'commit' })
    await content.fill('いま打った内容')
    await song.fill('いま打った曲')
    await release(page.getByRole('button', { name: '更新する' }))
    await expect(content).toHaveValue('いま打った内容')
    await expect(song).toHaveValue('いま打った曲')
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(`/events/${id}`)
    await expect(page.getByRole('main').getByText('いま打った内容')).toBeVisible()
    await expect(page.getByRole('main').getByText('いま打った曲').first()).toBeVisible()
  })
})
