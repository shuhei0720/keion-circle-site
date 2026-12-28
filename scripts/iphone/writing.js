// 調べるための一時の台本。キーボードを出したまま、上に文が増えるときの欄の位置を、直し方ごとに記録する。
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { openSafari, wait } from './driver.js'

const [udid, out] = process.argv.slice(2)
const MODES = ['now', 'html', 'html-sync', 'now-sync', 'none', 'none-auto']

const page = (mode) => `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { ${mode === 'none-auto' ? '' : 'overflow-anchor: none;'} }
  body { margin: 0; padding: 14px; font: 16px/24px sans-serif; background: #f2f0fa }
  textarea { display: block; width: 100%; height: 94px; box-sizing: border-box; font: inherit; border: 1px solid #a9c; outline-offset: 0 }
  textarea:focus { outline: 3px solid #78b9ff }
  .foot { position: sticky; bottom: 0; padding: 12px 0 16px; background: #f2f0fa }
  .foot button { height: 40px }
</style>
<p style="height:220px">${mode}</p><div id="log" style="padding:12px;background:#fff"></div><p id="status">考え中</p>
<label for="field">頼みたいこと</label><textarea id="field"></textarea>
<div style="height:260px">写真と動画</div><div class="foot"><button>中止</button></div><div style="height:500px">下</div>
<script>
  const field = document.querySelector('#field'), log = document.querySelector('#log'), view = window.visualViewport, mode = '${mode}'
  window.trace = []
  const see = (what, extra = {}) => window.trace.push({ t: Math.round(performance.now()), what, top: +field.getBoundingClientRect().top.toFixed(1), html: +document.documentElement.getBoundingClientRect().top.toFixed(1), y: +scrollY.toFixed(1), off: +view.offsetTop.toFixed(1), pageTop: +view.pageTop.toFixed(1), h: Math.round(view.height), chars: log.textContent.length, ...extra })
  const start = () => mode.startsWith('html') ? -document.documentElement.getBoundingClientRect().top : view.pageTop - view.offsetTop
  let last = 0
  function follow() {
    const now = field.getBoundingClientRect().top + start(), step = Math.round(now - last)
    see('before', { step })
    if (!mode.startsWith('none') && step !== 0) scrollBy(0, step)
    last = now - (now - last - step)
    if (step !== 0) see('after', { step })
  }
  const channel = new MessageChannel()
  channel.port1.onmessage = follow
  window.go = (times) => {
    last = field.getBoundingClientRect().top + start()
    see('start')
    const timer = setInterval(() => {
      log.textContent += 'ずっと話します。'
      if (mode.endsWith('sync')) follow()
      else requestAnimationFrame(() => channel.port2.postMessage(0))
      if (--times === 0) { clearInterval(timer); window.done = true }
    }, 100)
  }
  addEventListener('scroll', () => see('scroll'))
  view.addEventListener('resize', () => see('vv-resize'))
  view.addEventListener('scroll', () => see('vv-scroll'))
</script></html>`
http.createServer((request, response) => response.setHeader('content-type', 'text/html; charset=utf-8').end(page(request.url.slice(1)))).listen(3999)

const phone = await openSafari(udid, out)
const report = {}
for (const mode of MODES) {
  try {
    await phone.dismissWindow()
    await phone.web()
    await phone.go(`http://localhost:3999/${mode}`)
    await phone.until(`location.pathname === "/${mode}" && document.readyState === "complete"`, 120_000)
    await phone.reveal('#field')
    await phone.typeWeb('#field', '次は')
    await phone.openKeyboard()
    await wait(2000)
    const seen = []
    const look = async (name) => {
      const from = Date.now()
      await phone.shot(`${mode}-${name}`)
      seen.push({ name, from, to: Date.now(), clock: await phone.run('return Math.round(performance.now())') })
    }
    const rect = async (name) => {
      await phone.native()
      const from = Date.now()
      const [id] = await phone.find("type == 'XCUIElementTypeTextView'", { timeout: 5000 })
      seen.push({ name, rect: id ? await phone.rect(id) : null, took: Date.now() - from })
      await phone.web()
    }
    await look('0')
    await rect('はじめ')
    await phone.run('window.go(120)')
    for (let i = 1; i <= 5; i++) await look(String(i))
    await rect('途中')
    await phone.until('window.done === true', 60_000)
    await wait(1500)
    await look('終わり')
    await rect('終わり')
    report[mode] = { anchor: await phone.run('return CSS.supports("overflow-anchor", "none")'), seen, trace: JSON.parse(await phone.run('return JSON.stringify(window.trace)')) }
    console.log(mode, JSON.stringify(seen))
  } catch (error) {
    console.log(mode, `失敗: ${error.message}`)
    await phone.shot(`${mode}-error`, { source: true }).catch(() => {})
    await phone.web().catch(() => {})
  }
}
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report))
await phone.close()
process.exit(0)
