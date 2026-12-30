// 測り（あとで消す）。Mac の本物の Safari で、動画の途中へ進めるかを見る
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { seek, WAYS } from './zz-seek.mjs'

const FILES = {
  'iphone-spatial.mov': ['e2e/fixtures/iphone-spatial.mov', 'video/quicktime'],
  'clip.mp4': ['e2e/fixtures/clip.mp4', 'video/mp4'],
  'attendance.mp4': ['public/guide-clips/attendance.mp4', 'video/mp4'],
  'attendance.webm': ['public/guide-clips/attendance.webm', 'video/webm'],
}
const serve = (request, response) => {
  const name = request.url.slice(1).split('?')[0]
  if (!FILES[name]) return response.setHeader('content-type', 'text/html; charset=utf-8').end('<!doctype html><meta charset="utf-8"><body>測り')
  const body = readFileSync(FILES[name][0])
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '')
  const headers = { 'content-type': FILES[name][1], 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
  if (!range) return response.writeHead(200, { ...headers, 'content-length': body.length }).end(body)
  const [from, to] = [Number(range[1]), range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1]
  response.writeHead(206, { ...headers, 'content-range': `bytes ${from}-${to}/${body.length}`, 'content-length': to - from + 1 }).end(body.subarray(from, to + 1))
}
http.createServer(serve).listen(3998)
http.createServer(serve).listen(3997)

const DRIVER = process.env.DRIVER ?? 'http://localhost:4545'
const BROWSER = JSON.parse(process.env.BROWSER ?? '{"browserName":"safari"}')
const send = async (method, path, body) => {
  const { value } = await (await fetch(`${DRIVER}${path}`, { method, body: body && JSON.stringify(body) })).json()
  if (value?.error) throw new Error(`${path}: ${value.message}`)
  return value
}
const { sessionId, capabilities } = await send('POST', '/session', { capabilities: { alwaysMatch: BROWSER } })
console.log(`【${capabilities.browserName} ${capabilities.browserVersion}】`)
const base = `/session/${sessionId}`
await send('POST', `${base}/timeouts`, { script: 120_000 })
await send('POST', `${base}/url`, { url: 'http://localhost:3998/' })
const run = (args) => send('POST', `${base}/execute/async`, { script: `const done = arguments[arguments.length - 1]; (${seek})(arguments[0]).then(done, (e) => done('失敗 ' + e))`, args: [args] })
for (const name of Object.keys(FILES))
  for (const [label, way] of Object.entries(WAYS)) {
    console.log(`${name} 保存先・${label}: ${await run({ url: `http://localhost:3997/${name}?${encodeURIComponent(label)}`, cross: true, ...way }).catch((e) => e.message)}`)
    console.log(`${name} 端末・${label}: ${await run({ url: `/${name}`, asBlob: true, ...way }).catch((e) => e.message)}`)
  }
await send('DELETE', base)
process.exit(0)
