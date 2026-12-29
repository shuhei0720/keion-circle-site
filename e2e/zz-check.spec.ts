import type { Page } from '@playwright/test'
import { loginAsNewMember, uniqueTitle } from './helpers'
import { test } from './test'
import { withDatabase } from './database'

const FORM = (type: string, value: string) => `<!doctype html><html lang="ja"><body><form onsubmit="event.preventDefault(); window.sent = (window.sent || 0) + 1"><input id="t" type="${type}" name="t" value="${value}"><button>送る</button></form></body></html>`

const look = (page: Page) =>
  page.evaluate(() => {
    const field = document.querySelector<HTMLInputElement>('#t')!
    return `値「${field.value}」badInput=${field.validity.badInput} valid=${field.checkValidity()}`
  })
const sent = async (page: Page) => {
  await page.evaluate(() => ((window as unknown as { sent: number }).sent = 0))
  await page.getByRole('button').click()
  return `送れた=${await page.evaluate(() => (window as unknown as { sent: number }).sent)}`
}

test('測る: 時刻の欄の消し方', async ({ page, browserName }) => {
  const out: string[] = []
  const say = async (name: string) => out.push(`${name}: ${await look(page)} ${await sent(page)}`)
  for (const [type, value] of [['time', '23:30'], ['date', '2027-02-06']]) {
    const ways: Record<string, () => Promise<unknown>> = {
      そのまま: async () => {},
      'fill で空': () => page.locator('#t').fill(''),
      'プログラムで空': () => page.evaluate(() => void (document.querySelector<HTMLInputElement>('#t')!.value = '')),
      'キーで3つ消す': async () => {
        await page.locator('#t').focus()
        for (let i = 0; i < 3; i++) for (const key of ['Backspace', 'ArrowRight']) await page.keyboard.press(key)
      },
      'キーで1つ消す': async () => {
        await page.locator('#t').focus()
        await page.keyboard.press('Backspace')
      },
      '型を替えて空': () =>
        page.evaluate(() => {
          const field = document.querySelector<HTMLInputElement>('#t')!
          const { type } = field
          field.type = 'text'
          field.value = ''
          field.type = type
        }),
      'はじめの値も空': () =>
        page.evaluate(() => {
          const field = document.querySelector<HTMLInputElement>('#t')!
          field.value = ''
          field.defaultValue = ''
        }),
      '空にしてから入れ直して、キーで消す': async () => {
        await page.locator('#t').fill('')
        await page.locator('#t').fill(value)
        await page.locator('#t').focus()
        for (let i = 0; i < 3; i++) for (const key of ['Backspace', 'ArrowRight']) await page.keyboard.press(key)
      },
    }
    for (const [name, run] of Object.entries(ways)) {
      await page.setContent(FORM(type, value))
      await run()
      await say(`${type} ${name}`)
    }
  }
  console.log(`\n[測り] ${browserName} ${await page.evaluate(() => navigator.userAgent)}\n${out.join('\n')}`)
})

test('測る: 表の幅', async ({ page, browserName }) => {
  test.setTimeout(90000)
  await loginAsNewMember(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const out: string[] = []
  for (const day of ['2027-02-06', '2027-02-14', '2027-10-23']) {
    const at = (time: string) => new Date(`${day}T${time}:00.000Z`)
    const id = await withDatabase(async (prisma) => {
      const poll = await prisma.poll.create({
        data: { title: uniqueTitle('幅'), options: { create: [{ startsAt: at('13:00'), endsAt: at('17:00') }, { startsAt: at('18:00'), endsAt: at('21:00') }] } },
        select: { id: true, options: { select: { id: true } } },
      })
      for (let i = 1; i <= 9; i++) await prisma.pollGuest.create({ data: { pollId: poll.id, name: `見学${i}`, answers: { create: poll.options.map(({ id }) => ({ optionId: id, value: 'yes' })) } } })
      return poll.id
    })
    await page.goto(`/polls/${id}`)
    await page.locator('.board-table').scrollIntoViewIfNeeded()
    out.push(
      `${day} ` +
        (await page.evaluate(() => {
          const round = (n: number) => Math.round(n * 100) / 100
          const w = (s: string) => round(document.querySelector(s)?.getBoundingClientRect().width ?? 0)
          const scroll = document.querySelector('.board-scroll')!
          const table = document.querySelector<HTMLElement>('.board-table')!
          const time = document.querySelector<HTMLElement>('.board-table tbody .board-time')!
          const wide = (text: string, css = '') => {
            const span = document.createElement('span')
            span.style.cssText = `white-space:nowrap;position:absolute;${css}`
            span.textContent = text
            time.append(span)
            const { width } = span.getBoundingClientRect()
            span.remove()
            return round(width)
          }
          const person = document.querySelector<HTMLElement>('.board-table thead .board-person > *')!
          const before = { see: scroll.clientWidth, all: scroll.scrollWidth, day: w('.board-table tbody .board-day'), time: w('.board-table tbody .board-time'), count: w('.board-table .board-count.yes'), person: w('.board-table thead .board-person'), name: round(person.getBoundingClientRect().width), nameLine: getComputedStyle(person).lineHeight, nameSize: getComputedStyle(person).fontSize, mark: w('.board-table .board-mark .status-mark') }
          const chars = Object.fromEntries(['13:00〜17:00', '13:00', '0', ':', '〜', '最多', '10/23', '(土)'].map((text) => [text, [wide(text), wide(text, 'letter-spacing:0'), wide(text, 'letter-spacing:0;font-weight:400')]]))
          table.style.cssText = 'width:min-content;min-width:0'
          const style = document.createElement('style')
          document.head.append(style)
          const least = (css: string) => {
            style.textContent = css
            return round(table.getBoundingClientRect().width)
          }
          const small = '.board-table .day-label, .board-table .board-time { font-size: 12px !important }'
          const ways = { now: least(''), small: least(small), tight: least('.board-table .day-label, .board-table .board-time { letter-spacing: -0.6px !important }'), thin: least('.board-table .day-label, .board-table .day-label *, .board-table .board-time { font-weight: 400 !important }') }
          return JSON.stringify({ before, ways, weight: getComputedStyle(time).fontWeight, chars })
        }))
    )
  }
  console.log(`\n[測り] ${browserName}\n${out.join('\n')}`)
})

test('測る: コメントの縦書き', async ({ page, browserName }) => {
  test.setTimeout(90000)
  await loginAsNewMember(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const texts = ['17日は仕事のあとに行くので、19時を過ぎると思います。先に始めてください', '17日は13:00から。その前は仕事', '長い用事があります。長い用事があります。長い用事があります。']
  const at = (time: string) => new Date(`2027-02-06T${time}:00.000Z`)
  const id = await withDatabase(async (prisma) => {
    const poll = await prisma.poll.create({ data: { title: uniqueTitle('コメント'), options: { create: [{ startsAt: at('13:00'), endsAt: at('17:00') }] } }, select: { id: true, options: { select: { id: true } } } })
    for (const [i, comment] of texts.entries()) await prisma.pollGuest.create({ data: { pollId: poll.id, name: `見学${i}`, comment, answers: { create: poll.options.map(({ id }) => ({ optionId: id, value: 'yes' })) } } })
    return poll.id
  })
  await page.goto(`/polls/${id}`)
  await page.locator('.board-table').scrollIntoViewIfNeeded()
  const out = await page.locator('.board-comment').evaluateAll((items) => {
    const round = (n: number) => Math.round(n * 100) / 100
    const say = (item: HTMLElement) => {
      const range = document.createRange()
      range.selectNodeContents(item)
      const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.left / 4)))
      const box = item.getBoundingClientRect()
      const inner = range.getBoundingClientRect()
      item.style.whiteSpace = 'nowrap'
      const long = range.getBoundingClientRect().height
      item.style.whiteSpace = ''
      return `行 ${lines.size}（左の位置 ${[...lines].join('/')}）、枠 ${round(box.width)}×${round(box.height)}、中身 ${round(inner.width)}×${round(inner.height)}、1行にした長さ ${round(long)}`
    }
    const ways: Record<string, string> = { いま: '', 空き無し: 'text-autospace:no-autospace', 詰め無し: 'text-spacing-trim:space-all', 両方: 'text-autospace:no-autospace;text-spacing-trim:space-all' }
    return items.map((node) => {
      const item = node as HTMLElement
      const css = getComputedStyle(item)
      const kept = item.style.cssText
      const lines = Object.entries(ways).map(([name, extra]) => {
        item.style.cssText = `${kept};${extra}`
        return `  ${name}: ${say(item)}`
      })
      item.style.cssText = kept
      const probe = document.createElement('em')
      item.append(probe)
      probe.style.cssText = 'white-space:nowrap;font-style:normal'
      const chars = [...new Set([...item.textContent!])].map((char) => {
        probe.textContent = char.repeat(10)
        return `${char}${round(probe.getBoundingClientRect().height / 10 / parseFloat(css.fontSize))}`
      })
      probe.remove()
      return `${item.style.cssText} 字 ${css.fontSize} autospace=${css.getPropertyValue('text-autospace') || 'なし'} trim=${css.getPropertyValue('text-spacing-trim') || 'なし'}\n${lines.join('\n')}\n  1文字の長さ ${chars.join(' ')}`
    })
  })
  console.log(`\n[測り] ${browserName} コメント\n${out.join('\n')}`)
})
