import { expect, type Locator, type Page, type Request, type Route } from '@playwright/test'
import { addDays, instantToWallClock, toWallClockInput } from '@/lib/wallclock'
import { withDatabase } from './database'
import { askBox, clearButton, copiedText, holdScripts, loginAsAdminRole, loginAsMember, loginAsNewMember, newPageAs, pressAndAgree, pressByKey, uniqueTitle, waitReady } from './helpers'
import { test } from './test'
import { E2E_USERS } from './users'

/** 投票と候補を、データベースに直接用意する */
async function seedPoll(title: string, songs: string[]): Promise<string> {
  const { id } = await withDatabase((prisma) => prisma.songPoll.create({ data: { title, candidates: { create: songs.map((song) => ({ title: song })) } }, select: { id: true } }))
  return `/songs/${id}`
}

const row = (page: Page, song: string): Locator => page.locator('.songs > li').filter({ hasText: song })
/** 点の欄だけを見る。行の中には、票の印の読み上げ文（「◎ 3点」）もあるため */
const points = (page: Page, song: string): Locator => row(page, song).locator('.song-points')
const vote = (page: Page, song: string, mark: '◎' | '○' | '△' | '入れない') => page.getByRole('radiogroup', { name: `${song} への票` }).getByRole('radio', { name: mark }).check()
const save = async (page: Page) => {
  await page.getByRole('button', { name: '投票を保存' }).click()
  await expect(page.getByText('投票を保存しました')).toBeVisible()
}

test.describe('曲の投票', () => {
  test('管理者が作る → メンバーが候補を出して投票し、担当に入る → 決めると、ライブの課題曲に入る', async ({ page, browser }) => {
    const [title, eventTitle] = [uniqueTitle('曲の投票'), uniqueTitle('曲を決めるライブ')]
    // 投票を作るときに、ほかの試しで選ばれなかった候補も引き継がれる。同じ曲は足せないので、曲名は毎回変える
    const [songA, songB] = [uniqueTitle('曲A'), uniqueTitle('曲B')]
    await withDatabase((prisma) => prisma.event.create({ data: { title: eventTitle, content: '', date: addDays(instantToWallClock(new Date()), 40) } }))
    await loginAsAdminRole(page)
    await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: '曲', exact: true }).click()
    await page.getByRole('link', { name: '曲の投票を作る' }).click()
    await page.getByLabel('題名').fill(title)
    const option = page.getByLabel('ライブ', { exact: true }).locator('option', { hasText: eventTitle })
    await page.getByLabel('ライブ', { exact: true }).selectOption((await option.getAttribute('value'))!)
    await page.getByLabel('投票の締切').fill(toWallClockInput(addDays(instantToWallClock(new Date()), 20)).slice(0, 10))
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/songs\/c[a-z0-9]{20,}$/)
    const pollUrl = page.url()
    await expect(page.getByText('締切の前日の18時台にメールが届きます')).toBeVisible()

    // メンバーのホームの「やること」から開いて、候補を2曲出す
    const member = await newPageAs(browser, 'member')
    await member.getByRole('link', { name: title }).click()
    await expect(member.getByRole('heading', { level: 1, name: title })).toBeVisible()
    for (const [song, artist] of [[songA, '仮のバンド'], [songB, '']]) {
      await member.getByLabel('曲名', { exact: true }).fill(song)
      await member.getByLabel('アーティスト').fill(artist)
      await member.getByRole('button', { name: '候補に足す' }).click()
      await expect(row(member, song)).toBeVisible()
      await expect(member.getByLabel('曲名', { exact: true })).toHaveValue('')
    }
    await vote(member, `${songA}（仮のバンド）`, '◎')
    await vote(member, songB, '△')
    await save(member)
    await member.getByRole('button', { name: `${songA}（仮のバンド） の担当と投票した人` }).click()
    await member.getByLabel('楽器').selectOption('bass')
    await pressByKey(member.getByRole('button', { name: '担当に入れる' }))
    await expect(row(member, songA).getByRole('listitem').filter({ has: member.getByRole('img', { name: 'ベース' }) })).toContainText(E2E_USERS.member.name)

    // 読み込み直しても、票は残っている。投票したので、ホームの「やること」からは消える
    await member.reload()
    await expect(member.getByRole('radiogroup', { name: `${songB} への票` }).getByRole('radio', { name: '△' })).toBeChecked()
    await expect(points(member, songA)).toContainText('1位 3点')
    await expect(member.getByRole('link', { name: '曲を決める', exact: true })).toHaveCount(0)
    await member.goto('/')
    await expect(member.getByRole('heading', { name: 'ホーム' })).toBeVisible()
    await expect(member.getByRole('link', { name: title })).toHaveCount(0)

    // 管理者が、1位だけに決める
    await page.goto(pollUrl)
    await page.getByRole('link', { name: '曲を決める', exact: true }).click()
    await expect(page.getByRole('checkbox', { name: songA })).toBeChecked()
    await page.getByRole('checkbox', { name: songB }).uncheck()
    // 決める前に、選んだ曲の数で確かめる。やめれば、決まらない
    const decide = page.getByRole('button', { name: 'この曲に決める' })
    await decide.click()
    await expect(askBox(page)).toContainText('1曲に決めますか？')
    await pressByKey(askBox(page).getByRole('button', { name: 'キャンセル' }))
    await expect(page).toHaveURL(/\/decide$/)
    await pressAndAgree(decide)
    await page.waitForURL(/\/events\//)
    await expect(page.getByRole('heading', { level: 1, name: eventTitle })).toBeVisible()
    const songs = page.getByRole('table').filter({ hasText: '曲名' })
    await expect(songs).toContainText(`${songA}（仮のバンド）`)
    await expect(songs).toContainText(E2E_USERS.member.name)
    await expect(songs.getByRole('img', { name: 'ベース' })).toBeVisible()
    await expect(songs).not.toContainText(songB)

    // 決まったあとは、投票できない
    await member.goto(pollUrl)
    await expect(member.getByText('1曲に決定')).toBeVisible()
    await expect(member.getByRole('radiogroup')).toHaveCount(0)
    await expect(member.getByRole('button', { name: '投票を保存' })).toHaveCount(0)
  })

  test('投票の締切は、「消す」で無くせる', async ({ page }) => {
    const { id } = await withDatabase((prisma) => prisma.songPoll.create({ data: { title: uniqueTitle('締切を消す投票'), deadline: addDays(instantToWallClock(new Date()), 5) }, select: { id: true } }))
    await loginAsAdminRole(page)
    await page.goto(`/songs/${id}`)
    await expect(page.getByText('締切の前日の18時台にメールが届きます')).toBeVisible()
    await page.getByRole('link', { name: '編集', exact: true }).click()
    const clear = clearButton(page, '締切')
    await waitReady(clear)
    await clear.click()
    await expect(page.getByLabel('投票の締切')).toHaveValue('')
    await expect(clear).toHaveCount(0)
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(`/songs/${id}`)
    await expect(page.getByText('締切の前日の18時台にメールが届きます')).toHaveCount(0)
    await expect.poll(() => withDatabase((prisma) => prisma.songPoll.findUnique({ where: { id }, select: { deadline: true } }))).toEqual({ deadline: null })
  })

  test('ライブを選ぶと題名が入る。自分で打った題名は変わらない', async ({ page }) => {
    const [first, second] = [uniqueTitle('投票するライブ1'), uniqueTitle('投票するライブ2')]
    await withDatabase(async (prisma) => {
      for (const title of [first, second]) await prisma.event.create({ data: { title, content: '', date: addDays(instantToWallClock(new Date()), 41) } })
    })
    await loginAsAdminRole(page)
    await page.goto('/songs/new')
    const pick = async (title: string) => {
      const value = await page.getByLabel('ライブ', { exact: true }).locator('option', { hasText: title }).getAttribute('value')
      await page.getByLabel('ライブ', { exact: true }).selectOption(value!)
    }
    await pick(first)
    await expect(page.getByLabel('題名')).toHaveValue(`${first}の曲`)
    await pick(second)
    await expect(page.getByLabel('題名')).toHaveValue(`${second}の曲`)
    await page.getByLabel('題名').fill('自分で付けた題名')
    await pick(first)
    await expect(page.getByLabel('題名')).toHaveValue('自分で付けた題名')
  })

  test('持ち票を超えると、何票多いかが出て保存されない。減らすと保存できる', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('持ち票'), ['曲ア', '曲イ', '曲ウ'])
    await loginAsMember(page)
    await page.goto(path)
    await vote(page, '曲ア', '◎')
    await vote(page, '曲イ', '◎')
    await save(page)
    await vote(page, '曲ウ', '◎')
    const bar = page.locator('.vote-bar')
    await expect(bar).toContainText('◎は2票まで（いま3票）です')
    // 返事を待つ間に担当の欄を触っても、選んだ票の数え方は変わらない
    await page.getByRole('button', { name: '曲ア の担当と投票した人' }).click()
    let answer = () => {}
    const waiting = new Promise<void>((resolve) => (answer = resolve))
    await page.route(`**${path}`, async (route) => {
      if (route.request().method() === 'POST') await waiting
      await route.continue()
    })
    await page.getByRole('button', { name: '投票を保存' }).click()
    await page.getByLabel('担当する人', { exact: true }).selectOption('そのほか（名前を入れる）')
    await page.getByLabel('担当する人（登録していない人）').fill('ゲスト')
    await page.getByLabel('楽器').selectOption('drums')
    await expect(bar.getByText('◎は2票まで（いま3票）です', { exact: true })).toBeVisible()
    answer()
    await expect(page.getByRole('alert').filter({ hasText: '◎は2票まで（いま3票）です。減らして保存してください' })).toBeVisible()
    await expect(points(page, '曲ウ')).toContainText('0点')
    // 選んだ印は消えていないので、1つ減らせば保存できる
    await expect(page.getByRole('radiogroup', { name: '曲ウ への票' }).getByRole('radio', { name: '◎' })).toBeChecked()
    // 同じ文は、上の知らせの1つだけ。減らしたら、その知らせも消える
    await expect(bar.getByText('◎は2票まで（いま3票）です')).toHaveCount(1)
    await vote(page, '曲ア', '入れない')
    await expect(bar.getByText('減らして保存してください')).toHaveCount(0)
    await expect(bar).toContainText('残り')
    await save(page)
    await page.reload()
    await expect(points(page, '曲ア')).toContainText('0点')
    await expect(points(page, '曲ウ')).toContainText('3点')
  })

  test('切れ目のない長い曲名でも、曲を決めるページと、決まった曲の箱が、横にはみ出さない', async ({ page }) => {
    const long = `${'a'.repeat(80)}${uniqueTitle('').replace(/\s/g, '')}`
    const path = await seedPoll(uniqueTitle('長い曲名'), [long])
    await page.setViewportSize({ width: 390, height: 800 })
    await loginAsAdminRole(page)
    await page.goto(`${path}/decide`)
    const pick = page.locator('label.song-pick').filter({ hasText: long })
    // うしろの順位と点が、切れずに見える
    expect(await pick.evaluate((label) => label.scrollWidth <= label.clientWidth)).toBe(true)
    await pick.getByRole('checkbox').check()
    await pressAndAgree(page.getByRole('button', { name: 'この曲に決める' }))
    await expect(page.getByText('1曲に決定')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })

  test('表をまとめて貼れる。もうある曲はとばす。出した人は、直したり消したりできる', async ({ page, browser }) => {
    const path = await seedPoll(uniqueTitle('表から足す'), ['もうある曲'])
    await loginAsMember(page)
    await page.goto(path)
    await page.getByText('まとめて貼る').click()
    await page.getByLabel(/1行に1曲/).fill('曲名\tアーティスト\n貼った曲A\t仮のバンド\nもうある曲\t\n貼った曲B')
    await page.getByRole('button', { name: 'まとめて足す' }).click()
    await expect(page.getByText('2曲を足しました')).toBeVisible()
    await expect(page.locator('.songs > li')).toHaveCount(3)

    // ほかのメンバーには、直す・消すボタンが出ない
    const other = await newPageAs(browser, 'member2')
    await other.goto(path)
    await other.getByRole('button', { name: '貼った曲B の担当と投票した人' }).click()
    await expect(other.getByLabel('楽器')).toBeVisible()
    await expect(other.getByRole('button', { name: '候補から消す' })).toHaveCount(0)

    await page.getByRole('button', { name: '貼った曲A（仮のバンド） の担当と投票した人' }).click()
    await page.getByRole('link', { name: '貼った曲A（仮のバンド） を編集' }).click()
    // 前のページにも「曲名」の欄があるので、編集ページが出るのを待つ
    await page.waitForURL(/\/candidates\//)
    await expect(page.getByLabel('曲名', { exact: true })).toHaveValue('貼った曲A')
    await page.getByLabel('曲名', { exact: true }).fill('直した曲A')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(row(page, '直した曲A')).toBeVisible()
    await page.getByRole('button', { name: '貼った曲B の担当と投票した人' }).click()
    await pressAndAgree(page.getByRole('button', { name: '候補から消す' }))
    await expect(row(page, '貼った曲B')).toHaveCount(0)
    await expect(page.locator('.songs > li')).toHaveCount(2)
  })

  test('画面の準備が終わる前に押しても、返事が来る。保存も、断る知らせも出る', async ({ page, browser }) => {
    const path = await seedPoll(uniqueTitle('準備の前の投票'), ['曲ア', '曲イ', '曲ウ'])
    await loginAsAdminRole(page)
    // 縦に長くして、下に付いてくる保存の棒が、票の欄に重ならないようにする（JS なしだと、Playwright が送り直せない）
    const slow = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width: 1280, height: 1600 } })
    const early = await slow.newPage()
    await early.goto(path)
    await vote(early, '曲ア', '◎')
    await save(early)
    await expect(points(early, '曲ア')).toContainText('3点')
    await vote(early, '曲イ', '◎')
    await vote(early, '曲ウ', '◎')
    await early.getByRole('button', { name: '投票を保存' }).click()
    await expect(early.getByRole('alert').filter({ hasText: '◎は2票まで（いま3票）です' })).toBeVisible()

    await early.goto(`${path}/decide`)
    await early.getByRole('checkbox', { name: /曲ア/ }).uncheck()
    // 画面の準備の前は、選んだ曲を読めていないので、数を出さずに聞く
    await early.getByRole('button', { name: 'この曲に決める' }).click()
    await expect(askBox(early)).toContainText('選んだ曲に決めますか？')
    await askBox(early).getByRole('button', { name: '決める' }).click()
    await expect(early.getByRole('alert').filter({ hasText: '曲を選んでください' })).toBeVisible()
    await slow.close()
  })

  test('別の画面で入れた票を、開いたままの画面が消さない。保存中は票を変えられない', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('2つの画面'), ['曲ア', '曲イ'])
    await loginAsMember(page)
    await page.goto(path)
    const other = await page.context().newPage()
    await other.goto(path)
    await vote(other, '曲ア', '◎')
    await save(other)
    // 担当に入れると、この画面の中身も新しくなる。別の画面で入れた票の印も、ここで変わる
    await page.getByRole('button', { name: '曲イ の担当と投票した人' }).click()
    await page.getByLabel('楽器').selectOption('bass')
    await page.getByRole('button', { name: '担当に入れる' }).click()
    await expect(page.getByRole('img', { name: 'ベース' })).toBeVisible()
    await expect(points(page, '曲ア')).toContainText('3点')
    await expect(page.getByRole('radiogroup', { name: '曲ア への票' }).getByRole('radio', { name: '◎' })).toBeChecked()
    await vote(other, '曲ア', '○')
    await save(other)
    // 保存していない選択は、別の画面の票が届いても消えない
    await vote(page, '曲ア', '△')
    await page.getByRole('button', { name: '外す' }).click()
    await expect(page.getByRole('img', { name: 'ベース' })).toHaveCount(0)
    await expect(points(page, '曲ア')).toContainText('2点')
    await expect(page.getByRole('radiogroup', { name: '曲ア への票' }).getByRole('radio', { name: '△' })).toBeChecked()
    await expect(page.locator('.vote-bar').getByRole('status')).toHaveText('未保存')

    let answer = () => {}
    const waiting = new Promise<void>((resolve) => (answer = resolve))
    await page.route(`**${path}`, async (route) => {
      if (route.request().method() === 'POST') await waiting
      await route.continue()
    })
    await vote(page, '曲イ', '○')
    await page.getByRole('button', { name: '投票を保存' }).click()
    const mine = (song: string, mark: string) => page.getByRole('radiogroup', { name: `${song} への票` }).getByRole('radio', { name: mark })
    await expect(mine('曲ア', '◎')).toBeDisabled()
    answer()
    await expect(page.getByText('投票を保存しました')).toBeVisible()
    await expect(points(page, '曲ア')).toContainText('1点')
    await expect(points(page, '曲イ')).toContainText('2点')
    await expect(mine('曲ア', '△')).toBeChecked()
    await expect(mine('曲ア', '◎')).toBeEnabled()
  })

  test('ほかの画面でもう入れた担当を断ったときは、曲の投票の一覧も新しくなる。選んだ楽器は変わらない', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('古い画面の曲の担当'), ['曲ア', '曲イ'])
    await loginAsMember(page)
    await page.goto(path)
    const other = await page.context().newPage()
    await other.goto(path)
    const join = async (on: Page, song: string, instrument: string, label: string) => {
      await on.getByRole('button', { name: `${song} の担当と投票した人` }).click()
      await on.getByLabel('楽器', { exact: true }).selectOption(instrument)
      await on.getByRole('button', { name: '担当に入れる' }).click()
      await expect(row(on, song).getByRole('img', { name: label, exact: true })).toBeVisible()
    }
    await join(other, '曲ア', 'bass', 'ベース')
    await join(other, '曲イ', 'drums', 'ドラム')
    await join(page, '曲ア', 'bass', 'ベース')
    await expect(page.getByRole('alert').filter({ hasText: 'もう担当に入っています' })).toBeInViewport()
    await expect(page.getByLabel('楽器', { exact: true })).toHaveValue('bass')
  })

  test('曲の投票の担当にも、一覧に無い楽器を名前で入れられる', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('その他の担当'), ['曲ア'])
    await loginAsMember(page)
    await page.goto(path)
    // 「担当0・票0」は、押すと開くことが分かるように、開く・閉じるの印を付ける
    const toggle = page.getByRole('button', { name: '曲ア の担当と投票した人' })
    await expect(toggle).toHaveText(/担当0・票0\s*▼/)
    await toggle.click()
    await expect(toggle).toHaveText(/担当0・票0\s*▲/)
    const instrument = page.getByLabel('楽器', { exact: true })
    const name = page.getByLabel('楽器（名前）')
    const add = () => page.getByRole('button', { name: '担当に入れる' }).click()
    await instrument.selectOption('other')
    await name.fill('タンバリン')
    // スマホの幅でも、欄がフォームからはみ出さない。名前の欄は、行の空いている幅を使う（5文字ぶんしか見えないと、長い名前を書きながら読めない）
    await page.setViewportSize({ width: 390, height: 664 })
    expect(await page.locator('.part-form').evaluate((form) => form.scrollWidth <= form.clientWidth)).toBe(true)
    await expect.poll(async () => (await name.boundingBox())!.width).toBeGreaterThan(130)
    await add()
    await expect(row(page, '曲ア').getByRole('listitem').filter({ has: page.getByRole('img', { name: 'タンバリン', exact: true }) })).toContainText(E2E_USERS.member.name)
    // 次に入れるときも、同じ楽器が入っている
    await expect(instrument).toHaveValue('other')
    await expect(name).toHaveValue('タンバリン')
    // 「ギター」と書いたら、以前からある「ギター」の値で入る（同じ楽器を、2つの値にしない）。新しくは選べない値なので、次は選び直す
    await name.fill('ギター')
    await add()
    await expect(row(page, '曲ア').getByRole('img', { name: 'ギター', exact: true })).toBeVisible()
    await expect(instrument).toHaveValue('')
    await instrument.selectOption('other')
    await name.fill('🎸 ギター')
    await add()
    await expect(page.getByRole('alert').filter({ hasText: 'もう担当に入っています' })).toBeVisible()
    const parts = await withDatabase((prisma) => prisma.songPart.findMany({ where: { candidate: { songPollId: path.split('/').at(-1) } }, select: { instrument: true }, orderBy: { createdAt: 'asc' } }))
    expect(parts.map((part) => part.instrument)).toEqual(['タンバリン', 'guitar'])
  })

  test('楽器の名前が長い担当も、スマホの幅で、枠からはみ出さない', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('長い楽器の担当'), ['曲ア'])
    const long = 'あいうえおかきくけこさしすせそたちつてと'
    await page.setViewportSize({ width: 390, height: 664 })
    await loginAsMember(page)
    await page.goto(path)
    await page.getByRole('button', { name: '曲ア の担当と投票した人' }).click()
    await page.getByLabel('楽器', { exact: true }).selectOption('other')
    await page.getByLabel('楽器（名前）').fill(long)
    await page.getByRole('button', { name: '担当に入れる' }).click()
    const mark = row(page, '曲ア').getByRole('img', { name: long, exact: true })
    await expect(mark).toBeVisible()
    // 名前は、枠の中で折り返す
    expect(await mark.evaluate((el) => el.getBoundingClientRect().right <= el.closest('.song-panel')!.getBoundingClientRect().right)).toBe(true)
    expect(await row(page, '曲ア').locator('.song-panel').evaluate((panel) => panel.scrollWidth <= panel.clientWidth)).toBe(true)
  })

  test('この画面の選択が、保存した票と同じになったあとに、別の画面で変えた票を、古い印で上書きしない', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('同じ印'), ['曲ア', '曲イ'])
    await loginAsMember(page)
    await page.goto(path)
    const other = await page.context().newPage()
    await other.goto(path)
    await vote(page, '曲ア', '△')
    await vote(other, '曲ア', '△')
    await save(other)
    // 画面の中身を新しくすると、選択と保存した票がそろう
    await page.getByRole('button', { name: '曲イ の担当と投票した人' }).click()
    await page.getByLabel('楽器').selectOption('bass')
    await page.getByRole('button', { name: '担当に入れる' }).click()
    await expect(page.getByRole('img', { name: 'ベース' })).toBeVisible()
    await expect(page.locator('.vote-bar').getByRole('status')).toHaveText('')
    await vote(other, '曲ア', '◎')
    await save(other)
    await vote(page, '曲イ', '○')
    await save(page)
    await expect(points(page, '曲ア')).toContainText('3点')
    await expect(points(page, '曲イ')).toContainText('2点')
  })

  test('ほかの画面でもう足した曲を断ったときは、一覧も新しくなる。書いた曲名は残る', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('古い画面の候補'), ['曲ア'])
    await loginAsMember(page)
    await page.goto(path)
    const other = await page.context().newPage()
    await other.goto(path)
    const song = uniqueTitle('曲イ')
    for (const on of [other, page]) {
      await on.getByLabel('曲名', { exact: true }).fill(song)
      await on.getByRole('button', { name: '候補に足す' }).click()
      await expect(row(on, song)).toBeVisible()
    }
    await expect(page.getByRole('alert').filter({ hasText: 'もう候補にあります' })).toBeInViewport()
    await expect(page.getByLabel('曲名', { exact: true })).toHaveValue(song)
  })

  test('候補の入力: 閉じた欄の誤りは、開いて知らせる。遅れて見つかった動画を、次の曲に付けない', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('候補の入力'), ['もうある曲'])
    await loginAsMember(page)
    await page.goto(path)
    const [title, lyrics] = [page.getByLabel('曲名', { exact: true }), page.getByLabel('歌詞の URL')]
    await page.getByText('歌詞・曲の長さ・ひとこと').click()
    await lyrics.fill('uta-net.com/1')
    await page.getByText('歌詞・曲の長さ・ひとこと').click()
    await expect(lyrics).toBeHidden()
    await title.fill('入力の曲A')
    await page.getByRole('button', { name: '候補に足す' }).click()
    await expect(lyrics).toBeVisible()
    await lyrics.fill('')

    let found = () => {}
    const waiting = new Promise<void>((resolve) => (found = resolve))
    await page.route('**/api/youtube/search?**', async (route) => {
      await waiting
      await route.fulfill({ json: { videos: [{ url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', title: '入力の曲 公式', channel: '架空バンド' }] } }).catch(() => {})
    })
    await page.getByRole('button', { name: '曲名で探す' }).click()
    await expect(page.getByRole('button', { name: '検索中…' })).toBeVisible()
    // 待つ間にアーティストを入れても、探し続ける。動画の無いまま足してしまわない
    await page.getByLabel('アーティスト').fill('架空バンド')
    await page.getByRole('button', { name: '候補に足す' }).click()
    expect(await page.getByLabel('動画の URL').evaluate((input: HTMLInputElement) => input.validationMessage)).toContain('動画を検索中')
    await title.fill('入力の曲B')
    // 曲を変えたら、探すのをやめる
    await expect(page.getByRole('button', { name: '曲名で探す' })).toBeEnabled()
    found()
    await expect(page.getByLabel('動画の URL')).toHaveValue('')
    // 待っている間に曲を変えていなければ、入る
    await page.getByRole('button', { name: '曲名で探す' }).click()
    await expect(page.getByLabel('動画の URL')).toHaveValue('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
    // 曲名だけを直しても、どの動画が付いているかは分かる
    await title.fill('入力の曲C')
    await expect(page.getByLabel('入れた動画')).toBeVisible()
    await page.reload()
    await expect(row(page, '入力の曲A')).toHaveCount(0)
  })

  test('曲名を途中まで打つと候補が出て、押すと残りの欄も入る。動画は替えられる', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('曲名の候補'), ['もうある曲'])
    await page.route('**/api/youtube/search?**', async (route) => {
      expect(new URL(route.request().url()).searchParams.get('q')).toBe('放課後リフレイン 架空バンド')
      await route.fulfill({ json: { videos: ['aqz-KE-bpKQ', 'bqz-KE-bpKQ'].map((id, i) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: `動画${i + 1}`, channel: '長い名前のチャンネル'.repeat(8) })) } })
    })
    await loginAsMember(page)
    await page.goto(path)
    const [title, video] = [page.getByLabel('曲名', { exact: true }), page.getByLabel('動画の URL')]
    const options = page.getByRole('listbox', { name: '曲の候補' }).getByRole('option')
    await title.pressSequentially('ほうかご')
    // カラオケと、同じ曲のライブ版は出ない
    await expect(options).toHaveText(['放課後リフレイン架空バンド', '放課後のチャイム見本の三人組'])
    await options.first().click()
    await expect(options).toHaveCount(0)
    await expect(title).toHaveValue('放課後リフレイン')
    await expect(page.getByLabel('アーティスト')).toHaveValue('架空バンド')
    await expect(page.getByLabel('曲の長さ')).toHaveValue('4:05')
    await expect(video).toHaveValue('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
    // 長い題名でも、欄が枠からはみ出さない
    const [table, box] = [await page.locator('form .form-table').first().boundingBox(), await page.locator('main').boundingBox()]
    expect(table!.x + table!.width).toBeLessThanOrEqual(box!.x + box!.width)
    await page.getByLabel('入れた動画').selectOption({ index: 1 })
    await expect(video).toHaveValue('https://www.youtube.com/watch?v=bqz-KE-bpKQ')
    await page.getByRole('button', { name: '候補に足す' }).click()
    await expect(row(page, '放課後リフレイン')).toContainText('4:05')
    await expect(title).toHaveValue('')
    await expect(page.getByLabel('入れた動画')).toHaveCount(0)
  })

  test('動画を探す返事が10秒来なければ、やめて知らせる。そのまま候補に足せる', async ({ page }) => {
    await loginAsMember(page)
    await page.clock.install()
    await page.goto(await seedPoll(uniqueTitle('返事が来ない'), []))
    await page.route('**/api/youtube/search?**', () => {})
    await page.getByLabel('曲名', { exact: true }).fill('返事の来ない曲')
    await page.getByRole('button', { name: '曲名で探す' }).click()
    await expect(page.getByRole('button', { name: '検索中…' })).toBeVisible()
    await page.clock.fastForward(10_000)
    await expect(page.getByRole('alert').filter({ hasText: '検索できませんでした' })).toBeVisible()
    await page.getByRole('button', { name: '候補に足す' }).click()
    await expect(row(page, '返事の来ない曲')).toBeVisible()
  })

  test('曲名の候補: 続けて別の曲を押すと、あとの曲の動画だけが入る', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('候補の押し直し'), ['もうある曲'])
    const gate = () => {
      let open = () => {}
      return { opened: new Promise<void>((resolve) => (open = resolve)), open: () => open() }
    }
    const [first, second, firstAnswered] = [gate(), gate(), gate()]
    await page.route('**/api/youtube/search?**', async (route) => {
      const isFirst = new URL(route.request().url()).searchParams.get('q')!.startsWith('放課後')
      await (isFirst ? first : second).opened
      await route.fulfill({ json: { videos: [{ url: `https://www.youtube.com/watch?v=${isFirst ? 'aqz' : 'bqz'}-KE-bpKQ`, title: '公式', channel: '架空バンド' }] } }).catch(() => {})
      if (isFirst) firstAnswered.open()
    })
    await loginAsMember(page)
    await page.goto(path)
    const title = page.getByLabel('曲名', { exact: true })
    await title.fill('ほうかご')
    await page.getByRole('option').first().click()
    await expect(page.getByRole('button', { name: '検索中…' })).toBeVisible()
    await title.fill('よあけ')
    await page.getByRole('option').first().click()
    await expect(title).toHaveValue('夜明けのコード')
    // 1曲目の返事が届いても、2曲目を探し続ける
    first.open()
    await firstAnswered.opened
    await page.getByRole('button', { name: '候補に足す' }).click()
    await expect(page.getByRole('button', { name: '検索中…' })).toBeVisible()
    second.open()
    await expect(page.getByLabel('動画の URL')).toHaveValue('https://www.youtube.com/watch?v=bqz-KE-bpKQ')
    await page.getByRole('button', { name: '候補に足す' }).click()
    await expect(row(page, '夜明けのコード').getByRole('link', { name: '動画' })).toHaveAttribute('href', /bqz-KE-bpKQ/)
  })

  test('曲名の候補: キーボードで選べる。Esc と、ほかの欄へ移ったときに消える。前の言葉の候補は、あとから出ない', async ({ page }) => {
    const path = await seedPoll(uniqueTitle('候補の操作'), ['もうある曲'])
    await loginAsMember(page)
    await page.goto(path)
    const title = page.getByLabel('曲名', { exact: true })
    const list = page.getByRole('listbox', { name: '曲の候補' })
    await title.pressSequentially('ほうかご')
    await expect(list).toBeVisible()
    await title.press('Escape')
    await expect(list).toBeHidden()
    await title.press('End')
    await title.press('Backspace')
    await expect(list).toBeVisible()
    await title.press('Tab')
    await expect(page.getByLabel('アーティスト')).toBeFocused()
    await expect(list).toBeHidden()

    // 前の言葉の答えが遅れて届いても、いまの言葉の候補を消さない
    let release = () => {}
    const waiting = new Promise<void>((resolve) => (release = resolve))
    await page.route(/songs\/suggest\?q=%E3%81%AA%E3%81%A4$/, async (route) => {
      await waiting
      await route.continue().catch(() => {})
    })
    const isLate = (request: Request) => /songs\/suggest\?q=%E3%81%AA%E3%81%A4$/.test(request.url())
    const [late, ended] = [page.waitForRequest(isLate), Promise.any([page.waitForEvent('requestfailed', isLate), page.waitForEvent('requestfinished', isLate)])]
    await title.fill('なつ')
    await late
    await title.fill('よあけ')
    await expect(list.getByRole('option')).toHaveText(['夜明けのコード見本の三人組'])
    release()
    await ended
    await expect(list.getByRole('option')).toHaveText(['夜明けのコード見本の三人組'])
    await title.press('ArrowDown')
    await expect(list.getByRole('option', { selected: true })).toHaveText('夜明けのコード見本の三人組')
    await title.press('Enter')
    await expect(title).toHaveValue('夜明けのコード')
    await expect(page.getByLabel('アーティスト')).toHaveValue('見本の三人組')

    // 一覧の外を押しても消える。候補を出せないときは、出ないまま手で入力できる
    await title.fill('ほうかご')
    await expect(list).toBeVisible()
    await page.getByRole('heading', { name: '候補を出す' }).click()
    await expect(list).toBeHidden()
    const refused = page.waitForResponse('**/api/songs/suggest?**')
    await title.fill('ことわる')
    expect(await (await refused).json()).toEqual({ songs: [] })
    await expect(list).toBeHidden()
    await page.getByRole('button', { name: '候補に足す' }).click()
    await expect(row(page, 'ことわる')).toBeVisible()
  })
})

test('曲の投票の催促の文面には、見ている本人の名前を入れない（自分あての催促にしない）', async ({ page, browserName }) => {
  const [title, song] = [uniqueTitle('催促の投票'), uniqueTitle('催促の曲')]
  const url = await seedPoll(title, [song])
  // 1票入るまでは、案内文。ほかの人が1票入れると、催促の文面になる
  await loginAsAdminRole(page)
  await page.goto(url)
  await expect(page.getByRole('button', { name: '案内文をコピー' })).toBeVisible()
  await withDatabase(async (prisma) => {
    const voter = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.member2.email }, select: { id: true } })
    const candidate = await prisma.songCandidate.findFirstOrThrow({ where: { title: song }, select: { id: true } })
    await prisma.songVote.create({ data: { candidateId: candidate.id, userId: voter.id, value: 'best' } })
  })
  await page.reload()
  const text = await copiedText(page, page.getByRole('button', { name: '催促の文面をコピー' }), browserName)
  expect(text).toContain(`【曲の投票】${title}`)
  const names = text.split(/[、\n]/)
  expect(names).toContain(`${E2E_USERS.member.name}さん`)
  // 投票した人と、見ている本人（まだ投票していない）は、入れない
  expect(names).not.toContain(`${E2E_USERS.member2.name}さん`)
  expect(names).not.toContain(`${E2E_USERS.admin.name}さん`)
})

test.describe('課題曲の担当と、演奏した曲', () => {
  const seedEvent = (title: string, days: number, songs: { title: string; sheetUrl?: string; youtubeUrl?: string; parts: { instrument: string; player: string }[] }[]) =>
    withDatabase((prisma) =>
      prisma.event.create({
        data: { title, content: '', date: addDays(instantToWallClock(new Date()), days), songs: JSON.stringify(songs.map((song) => ({ sheetUrl: '', youtubeUrl: '', ...song }))) },
        select: { id: true },
      })
    )

  test('ほかの画面でもう入った担当を断ったときは、課題曲の表も新しくなる。選んだ楽器は変わらない', async ({ page }) => {
    const { id } = await seedEvent(uniqueTitle('古い画面の担当'), 10, [{ title: '曲ア', parts: [] }, { title: '曲イ', parts: [] }])
    await loginAsMember(page)
    await page.goto(`/events/${id}`)
    const other = await page.context().newPage()
    await other.goto(`/events/${id}`)
    const join = async (on: Page, song: string, instrument: string) => {
      await on.getByLabel('担当に入る曲').selectOption({ label: song })
      await on.getByLabel('楽器').selectOption(instrument)
      await on.getByRole('button', { name: '担当に入る' }).click()
      await expect(on.getByRole('row').filter({ hasText: song })).toContainText(E2E_USERS.member.name)
    }
    await join(other, '曲ア', 'bass')
    await join(other, '曲イ', 'drums')
    await join(page, '曲ア', 'bass')
    await expect(page.getByRole('alert').filter({ hasText: 'もう担当に入っています' })).toBeInViewport()
    await expect(page.getByLabel('楽器')).toHaveValue('bass')
  })

  test('選んでいる間に課題曲が変わったら、断って、選び直してもらう（同じ番号の、別の曲を選んだままにしない）', async ({ page }) => {
    const song = (title: string) => ({ title, sheetUrl: '', youtubeUrl: '', parts: [] })
    const { id } = await seedEvent(uniqueTitle('途中で変わる曲'), 10, [song('曲ア'), song('曲イ')])
    await loginAsMember(page)
    await page.goto(`/events/${id}`)
    await page.getByLabel('担当に入る曲').selectOption({ label: '曲イ' })
    await page.getByLabel('楽器').selectOption('bass')
    await withDatabase((prisma) => prisma.event.update({ where: { id }, data: { songs: JSON.stringify([song('曲ア'), song('曲ウ'), song('曲イ')]) } }))
    await page.getByRole('button', { name: '担当に入る' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '課題曲が変わっています' })).toBeInViewport()
    await expect(page.getByLabel('担当に入る曲').getByRole('option')).toHaveText(['曲を選ぶ', '曲ア', '曲ウ', '曲イ'])
    await expect(page.getByLabel('担当に入る曲')).toHaveValue('')
  })

  test('メンバーが、ライブの課題曲の担当に入り、外れる。画面の準備が終わる前に押しても入れる', async ({ page, browser }) => {
    const { id } = await seedEvent(uniqueTitle('担当のライブ'), 10, [{ title: '曲ア', parts: [] }, { title: '曲イ', parts: [{ instrument: 'vocal', player: '歌う人' }] }, { title: '曲ウ', parts: [{ instrument: 'drums', player: '' }] }])
    await loginAsMember(page)
    await page.goto(`/events/${id}`)
    const table = page.getByRole('table').filter({ hasText: '曲名' })
    const me = E2E_USERS.member.name
    await page.getByLabel('担当に入る曲').selectOption({ label: '曲イ' })
    await page.getByLabel('楽器').selectOption('bass')
    await page.getByRole('button', { name: '担当に入る' }).click()
    await expect(page.getByRole('status').filter({ hasText: '「曲イ」のベースに入りました。' })).toBeVisible()
    await expect(table.getByRole('row').filter({ hasText: '曲イ' })).toContainText(me)
    await expect(table.getByRole('row').filter({ hasText: '曲イ' }).getByRole('img', { name: 'ベース' })).toBeVisible()
    await expect(table.getByRole('row').filter({ hasText: '曲ア' })).toContainText('未定')
    // 次に入るときも、同じ楽器が選ばれている
    await expect(page.getByLabel('楽器')).toHaveValue('bass')
    // ほかの人の担当には、外すボタンが出ない
    await expect(table.getByRole('button')).toHaveCount(1)

    // 通信が切れたら、前の「入りました」を消して、分からなかったことだけを知らせる
    const cut = (route: Route) => (route.request().method() === 'POST' ? route.abort() : route.continue())
    await page.route(`**/events/${id}`, cut)
    await page.getByLabel('担当に入る曲').selectOption({ label: '曲ア' })
    await page.getByLabel('楽器').selectOption('drums')
    await page.getByRole('button', { name: '担当に入る' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '通信が切れて' })).toBeVisible()
    await expect(page.getByText('に入りました。')).toHaveCount(0)
    await page.unroute(`**/events/${id}`, cut)
    await page.reload()

    await page.getByRole('button', { name: '曲イ のベースから外れる' }).click()
    await expect(table).not.toContainText(me)
    // 外れたあとに「入りました」を残さない
    await expect(page.getByText('に入りました。')).toHaveCount(0)

    // 空いている担当に入ってから外れると、「未定」に戻る
    const vacant = table.getByRole('row').filter({ hasText: '曲ウ' })
    await expect(vacant).toContainText('🥁 未定')
    await page.getByLabel('担当に入る曲').selectOption({ label: '曲ウ' })
    await page.getByLabel('楽器').selectOption('drums')
    await page.getByRole('button', { name: '担当に入る' }).click()
    await expect(vacant).toContainText(`🥁 ${me}`)
    await expect(vacant).not.toContainText('未定')
    await page.getByRole('button', { name: '曲ウ のドラムから外れる' }).click()
    await expect(vacant).not.toContainText(me)
    await expect(vacant).toContainText('🥁 未定')

    const slow = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
    const early = await slow.newPage()
    await early.goto(`/events/${id}`)
    await early.getByLabel('担当に入る曲').selectOption({ label: '曲ア' })
    await early.getByLabel('楽器').selectOption('drums')
    await early.getByRole('button', { name: '担当に入る' }).click()
    await expect(early.getByRole('status').filter({ hasText: '「曲ア」のドラムに入りました。' })).toBeVisible()
    await expect(early.getByRole('row').filter({ hasText: '曲ア' })).toContainText(`🥁 ${me}`)
    await slow.close()
  })

  test('管理者がライブを直している間に、メンバーが担当に入っても、管理者の保存は通る。入った担当は消えない', async ({ page, browser }) => {
    const title = uniqueTitle('直している間の担当')
    const { id } = await seedEvent(title, 10, [{ title: '曲ア', parts: [] }, { title: '曲イ', parts: [{ instrument: 'vocal', player: '歌う人' }] }])
    await loginAsAdminRole(page)
    await page.goto(`/events/${id}/edit`)
    await page.getByLabel('題名').fill(`${title}（直した）`)
    await page.getByLabel('内容').fill('直している間に書いた内容')

    const member = await newPageAs(browser, 'member')
    await member.goto(`/events/${id}`)
    await member.getByLabel('担当に入る曲').selectOption({ label: '曲イ' })
    await member.getByLabel('楽器').selectOption('bass')
    await member.getByRole('button', { name: '担当に入る' }).click()
    await expect(member.getByRole('status').filter({ hasText: '「曲イ」のベースに入りました。' })).toBeVisible()
    await member.context().close()

    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page.getByRole('heading', { level: 1, name: `${title}（直した）` })).toBeVisible()
    await expect(page.getByText('直している間に書いた内容')).toBeVisible()
    const song = page.getByRole('table').filter({ hasText: '曲名' }).getByRole('row').filter({ hasText: '曲イ' })
    await expect(song).toContainText('歌う人')
    await expect(song).toContainText(E2E_USERS.member.name)
  })

  test('一覧に無い楽器は、「その他」に名前を書いて担当に入る。次に入るときも、その名前が入っている', async ({ page }) => {
    const { id } = await seedEvent(uniqueTitle('その他の楽器のライブ'), 10, [{ title: '曲ア', parts: [] }, { title: '曲イ', parts: [] }])
    const { name: me } = await loginAsNewMember(page)
    await page.goto(`/events/${id}`)
    const table = page.getByRole('table').filter({ hasText: '曲名' })
    const instrument = page.getByLabel('楽器', { exact: true })
    const name = page.getByLabel('楽器（名前）')
    const join = async (song: string) => {
      await page.getByLabel('担当に入る曲').selectOption({ label: song })
      await page.getByRole('button', { name: '担当に入る' }).click()
    }
    // 「その他」を選ぶまで、名前の欄は出ない
    await instrument.selectOption('bass')
    await expect(name).toHaveCount(0)
    await instrument.selectOption('other')
    await name.fill('タンバリン')
    // スマホの幅でも、欄がフォームからも、画面からもはみ出さない
    await page.setViewportSize({ width: 390, height: 664 })
    // 幅を変えた直後は、メニューの印の置き直しが1コマ遅れる。落ち着くまで待つ
    await expect.poll(() => page.locator('.join-song').evaluate((form) => form.scrollWidth <= form.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await join('曲ア')
    await expect(page.getByRole('status').filter({ hasText: '「曲ア」のタンバリンに入りました。' })).toBeVisible()
    await expect(table.getByRole('row').filter({ hasText: '曲ア' })).toContainText(`🎵タンバリン ${me}`)
    // 次に入るときも、同じ楽器が入っている
    await expect(instrument).toHaveValue('other')
    await expect(name).toHaveValue('タンバリン')

    // 同じ担当には、書き方が違っても（前後の空白・印）2回入れない。断られても、書いた名前は残る
    await name.fill(' 🎵タンバリン ')
    await join('曲ア')
    await expect(page.getByRole('alert').filter({ hasText: 'もう担当に入っています' })).toBeVisible()
    await expect(name).toHaveValue(' 🎵タンバリン ')
    // 名前を書かなければ、「その他」で入る
    await name.fill('')
    await join('曲イ')
    await expect(page.getByRole('status').filter({ hasText: '「曲イ」のその他に入りました。' })).toBeVisible()
    // 一覧にある楽器の名前を書いたら、一覧の楽器で入る
    await name.fill('ベース')
    await join('曲イ')
    await expect(page.getByRole('status').filter({ hasText: '「曲イ」のベースに入りました。' })).toBeVisible()
    await expect(table.getByRole('row').filter({ hasText: '曲イ' }).getByRole('img', { name: 'ベース' })).toBeVisible()
    await expect(instrument).toHaveValue('bass')
    await expect(name).toHaveCount(0)

    await page.getByRole('button', { name: '曲ア のタンバリンから外れる' }).click()
    await expect(table.getByRole('row').filter({ hasText: '曲ア' })).not.toContainText(me)
    const saved = await withDatabase((prisma) => prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } }))
    expect(JSON.parse(String(saved.songs)).map((song: { parts: unknown }) => song.parts)).toEqual([[], [{ instrument: 'other', player: me }, { instrument: 'bass', player: me }]])

    // 遅い回線で、画面の準備が終わる前に「その他」を選んでも、名前の欄が出る
    const release = await holdScripts(page)
    await page.goto(`/events/${id}`, { waitUntil: 'commit' })
    await page.getByLabel('担当に入る曲').selectOption({ label: '曲ア' })
    await instrument.selectOption('other')
    const button = page.getByRole('button', { name: '担当に入る' })
    await release(button)
    await name.fill('カズー')
    await expect(page.getByLabel('担当に入る曲')).toHaveValue('0:曲ア')
    await button.click()
    await expect(page.getByRole('status').filter({ hasText: '「曲ア」のカズーに入りました。' })).toBeVisible()
    // 入れたら、欄は前に入った楽器（うしろの曲のベース）に戻る。書いた名前を、次に入る曲へ持ち越さない
    await expect(instrument).toHaveValue('bass')
    await expect(name).toHaveCount(0)
  })

  test('これからのライブでは、空いている担当が「未定」と出る。楽器が名前で入っている空きにも入れる。曲名の無い曲は「（曲名なし）」と出る', async ({ page, browserName }) => {
    // 楽器を名前（「ドラム」）で持つ担当は、以前のデータにだけある
    const songs = [{ title: '曲ア', parts: [{ instrument: 'ドラム', player: '' }, { instrument: 'vocal', player: '歌う人' }] }, { title: '', parts: [{ instrument: 'bass', player: '' }] }]
    const { id: past } = await seedEvent(uniqueTitle('空きのあった前のライブ'), -3, songs)
    const { id } = await seedEvent(uniqueTitle('空きのあるライブ'), 10, songs)
    const { name: me } = await loginAsNewMember(page)
    const table = page.getByRole('table').filter({ hasText: '曲名' })
    const first = table.getByRole('row').filter({ hasText: '曲ア' })
    // 終わったライブでは、決まらなかった担当は出さない（ライブの一覧と同じ）
    await page.goto(`/events/${past}`)
    await expect(first).toContainText('🎤 歌う人')
    await expect(first).not.toContainText('未定')

    await page.goto(`/events/${id}`)
    await expect(first).toContainText('🥁 未定')
    await page.getByLabel('担当に入る曲').selectOption({ label: '曲ア' })
    await page.getByLabel('楽器', { exact: true }).selectOption('drums')
    await page.getByRole('button', { name: '担当に入る' }).click()
    await expect(page.getByRole('status').filter({ hasText: '「曲ア」のドラムに入りました。' })).toBeVisible()
    // 空きが埋まる（「未定」を残したまま、担当を1つ増やさない）
    await expect(first).toContainText(`🥁 ${me}`)
    await expect(first).not.toContainText('未定')
    await expect(first.getByRole('img', { name: 'ドラム' })).toHaveCount(1)

    // 曲名の無い曲は、選ぶ欄でも、ボタンの名前でも、案内文でも「（曲名なし）」
    await page.getByLabel('担当に入る曲').selectOption({ label: '（曲名なし）' })
    await page.getByLabel('楽器', { exact: true }).selectOption('bass')
    await page.getByRole('button', { name: '担当に入る' }).click()
    await expect(page.getByRole('button', { name: '（曲名なし） のベースから外れる' })).toBeVisible()
    const text = await copiedText(page, page.getByRole('button', { name: '案内文をコピー' }), browserName)
    expect(text).toContain('■ 課題曲1: 曲ア\n')
    expect(text).toContain('■ 課題曲2: （曲名なし）\n')
  })

  test('楽器の名前が長い担当がいても、スマホの幅で、課題曲の表が枠に収まり、曲名と資料が読める', async ({ page }) => {
    const long = 'あいうえおかきくけこさしすせそたちつてと'
    const parts = [{ instrument: long, player: '歌う人' }, { instrument: '🪗アコーディオン', player: '弾く人' }]
    const { id } = await seedEvent(uniqueTitle('長い楽器のライブ'), 10, [{ title: '曲ア', sheetUrl: 'https://example.com/a.pdf', youtubeUrl: 'https://youtu.be/x', parts }])
    await page.setViewportSize({ width: 390, height: 664 })
    await loginAsMember(page)
    await page.goto(`/events/${id}`)
    const table = page.getByRole('table').filter({ hasText: '曲名' })
    const song = table.getByRole('row').filter({ hasText: '曲ア' })
    await expect(song).toContainText(`🎵${long} 歌う人`)
    // 絵文字で始まる名前には、印を足さない
    await expect(song).toContainText('🪗アコーディオン 弾く人')
    await expect(song).not.toContainText('🎵🪗')
    // 表が枠より広くならず、曲名の列は読める幅のまま
    await expect.poll(() => table.evaluate((el) => el.parentElement!.scrollWidth <= el.parentElement!.clientWidth)).toBe(true)
    expect(await song.getByRole('cell').first().evaluate((cell) => cell.getBoundingClientRect().width)).toBeGreaterThan(80)
    // 「YouTube」「楽譜」が、途中で折れない
    for (const link of ['YouTube', '楽譜']) expect(await song.getByRole('link', { name: link }).evaluate((a) => a.getClientRects().length)).toBe(1)

    // 「その他」の名前の欄は、行の空いている幅を使う。フォームからも、画面からもはみ出さない
    await page.getByLabel('楽器', { exact: true }).selectOption('other')
    const name = page.getByLabel('楽器（名前）')
    await expect.poll(async () => (await name.boundingBox())!.width).toBeGreaterThan(130)
    expect(await page.locator('.join-song').evaluate((form) => form.scrollWidth <= form.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })

  test('終わったライブの曲が、曲ごとにまとまって並び、絞り込める。終わったライブでは担当に入れない', async ({ page }) => {
    const [song, other, player] = [uniqueTitle('演奏した曲'), uniqueTitle('別の曲'), uniqueTitle('歌った人')]
    const [older, newer] = [uniqueTitle('古いライブ'), uniqueTitle('新しいライブ')]
    await seedEvent(older, -400, [{ title: song, parts: [{ instrument: 'vocal', player }] }, { title: other, parts: [] }])
    const { id } = await seedEvent(newer, -3, [{ title: song, parts: [] }])
    await loginAsMember(page)
    await page.goto('/songs')
    const played = page.locator('.played-songs > li')
    await page.getByLabel('演奏した曲を絞り込む').fill(player)
    await expect(played).toHaveCount(1)
    await expect(played).toContainText('2回')
    await expect(played).toContainText(`🎤 ${player}`)
    await expect(played.getByRole('link')).toHaveText([newer, older])
    await page.getByLabel('演奏した曲を絞り込む').fill(older)
    await expect(played).toHaveCount(2)
    await page.getByLabel('演奏した曲を絞り込む').fill(newer)
    await played.getByRole('link', { name: newer }).click()
    await page.waitForURL(`**/events/${id}`)
    await expect(page.getByText('終了した予定です。')).toBeVisible()
    await expect(page.getByRole('button', { name: '担当に入る' })).toHaveCount(0)

    // 遅い回線で、画面の準備が終わる前に入れた文字でも絞り込む
    const release = await holdScripts(page)
    await page.goto('/songs', { waitUntil: 'commit' })
    const search = page.getByLabel('演奏した曲を絞り込む')
    await search.fill(player)
    await release(search)
    await expect(played).toHaveCount(1)
  })
})
