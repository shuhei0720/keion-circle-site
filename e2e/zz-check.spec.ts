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

test('時刻の欄の消し方', async ({ page, browserName }) => {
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

test('表の幅', async ({ page, browserName }) => {
  test.setTimeout(90000)
  await loginAsNewMember(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const out: string[] = []
  for (const day of ['2027-02-06', '2027-10-23']) {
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
          return JSON.stringify({ before, min: round(table.getBoundingClientRect().width), weight: getComputedStyle(time).fontWeight, chars })
        }))
    )
  }
  console.log(`\n[測り] ${browserName}\n${out.join('\n')}`)
})
