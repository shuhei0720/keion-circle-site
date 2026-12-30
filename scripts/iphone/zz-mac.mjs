// 測り（あとで消す）。Mac の本物の Safari で、通知用の sw.js が動いているページから、選んだファイルを送ると空になるかを見る
import { readFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const FILE = path.resolve('e2e/fixtures/clip.mp4')
const PAGE = '<!doctype html><meta charset="utf-8"><body><input type="file" id="f">'
const serve = async (request, response) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'PUT,POST', 'access-control-allow-headers': '*' }
  if (request.url === '/sw.js') return response.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync('public/sw.js'))
  if (request.method === 'OPTIONS') return response.writeHead(200, cors).end()
  if (request.method === 'GET') return response.writeHead(200, { 'content-type': 'text/html' }).end(PAGE)
  let size = 0
  for await (const chunk of request) size += chunk.length
  response.writeHead(200, { ...cors, 'content-type': 'text/plain' }).end(`${size}（長さの欄 ${request.headers['content-length']}）`)
}
http.createServer(serve).listen(3998)
http.createServer(serve).listen(3997)

const DRIVER = process.env.DRIVER ?? 'http://localhost:4545'
const BROWSER = JSON.parse(process.env.BROWSER ?? '{"browserName":"safari"}')
const send = async (method, where, body) => {
  const { value } = await (await fetch(`${DRIVER}${where}`, { method, body: body && JSON.stringify(body) })).json()
  if (value?.error) throw new Error(`${where}: ${value.message}`)
  return value
}
const { sessionId, capabilities } = await send('POST', '/session', { capabilities: { alwaysMatch: BROWSER } })
console.log(`【${capabilities.browserName} ${capabilities.browserVersion}】 元の大きさ ${readFileSync(FILE).length}`)
const base = `/session/${sessionId}`
await send('POST', `${base}/timeouts`, { script: 60_000 })
const run = (body) => send('POST', `${base}/execute/async`, { script: `const done = arguments[arguments.length - 1]; (async () => { ${body} })().then(done, (e) => done('失敗 ' + e))`, args: [] })

const xhr = (body) => `const file = document.querySelector('#f').files[0]; const body = ${body}
  return new Promise((ok) => { const x = new XMLHttpRequest(); x.onload = () => ok(x.status + ' ' + x.responseText); x.onerror = () => ok('通信の失敗'); x.open('PUT', TO); x.send(body) })`
const WAYS = {
  そのまま: 'file',
  '全部を slice': 'file.slice(0, file.size, file.type)',
  '後ろ半分を slice': 'file.slice(40000, file.size, file.type)',
  メモリに読んで: 'new Blob([await file.slice(0, 50000).arrayBuffer()])',
  フォームに入れて: "(() => { const form = new FormData(); form.set('file', file); return form })()",
}
async function measure(title) {
  const controlled = await run('return String(Boolean(navigator.serviceWorker.controller))')
  for (const [label, body] of Object.entries(WAYS))
    for (const to of ['http://localhost:3997/up', '/up']) {
      const input = await send('POST', `${base}/element`, { using: 'css selector', value: '#f' })
      await send('POST', `${base}/element/${Object.values(input)[0]}/value`, { text: FILE })
      console.log(`${title}（sw ${controlled}）${to === '/up' ? '同じサイト' : 'よそ'}・${label}: ${await run(xhr(body).replace('TO', JSON.stringify(to))).catch((e) => e.message)}`)
    }
}
await send('POST', `${base}/url`, { url: 'http://localhost:3998/' })
await measure('通知オフ')
console.log(await run("await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; return '登録した'"))
await send('POST', `${base}/url`, { url: 'http://localhost:3998/again' })
await measure('通知オン')
await send('DELETE', base)
process.exit(0)
