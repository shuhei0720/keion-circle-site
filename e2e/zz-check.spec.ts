import { test } from './test'

const TEXT = '仕事のあとに行くので先に始めてください'
const FONTS = ['sans-serif', 'IPAGothic', 'IPAPGothic', 'WenQuanYi Zen Hei', 'Noto Sans CJK JP', 'Unifont']
const WAYS: Record<string, string> = {
  いま: '',
  行の高さなし: 'line-height:normal',
  詰めなし: 'font-kerning:none',
  縦の詰めなし: "font-feature-settings:'vkrn' 0,'vpal' 0,'vert' 1",
  立てる: 'text-orientation:upright',
  間: 'letter-spacing:0.02px',
  太字: 'font-weight:700',
  折り返しふつう: 'word-break:normal',
}

test('測る: 縦書きの漢字の長さ', async ({ page, browserName, browser }, info) => {
  await page.setViewportSize({ width: 1000, height: 1500 })
  const blocks = FONTS.map(
    (font) =>
      `<h2 style="font:14px sans-serif">${font}</h2><div style="display:flex;gap:12px">${Object.entries(WAYS)
        .map(([name, css]) => `<div><small>${name}</small><p data-font="${font}" data-way="${name}" lang="ja" style="margin:0;writing-mode:vertical-rl;font-family:'${font}';font-size:12px;line-height:1.15;word-break:break-all;height:180px;${css}">${TEXT}</p></div>`)
        .join('')}</div>`,
  )
  await page.setContent(`<!doctype html><html lang="ja"><body style="background:#fff">${blocks.join('').replaceAll("'sans-serif'", 'sans-serif')}</body></html>`)
  await page.evaluate(() => document.fonts.ready)
  const out = await page.locator('p').evaluateAll((items) =>
    items.map((node) => {
      const item = node as HTMLElement
      const probe = document.createElement('em')
      probe.style.cssText = 'white-space:nowrap;font-style:normal'
      item.append(probe)
      const lengths = ['仕', '事', '行', '先', 'の', 'あ', '。'].map((char) => {
        probe.textContent = char.repeat(10)
        return `${char}${Math.round(probe.getBoundingClientRect().height / 1.2) / 100}`
      })
      probe.remove()
      return `${item.dataset.font} / ${item.dataset.way}: ${lengths.join(' ')}`
    }),
  )
  await info.attach('縦書き', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
  console.log(`\n[測り] ${browserName} ${browser.version()}\n${out.join('\n')}`)
})
