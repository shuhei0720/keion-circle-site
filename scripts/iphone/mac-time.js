// 測り（あとで消す）。Mac の Safari で、時刻の欄を空にしたときの入力チェックを見る
import http from 'node:http'

const VALUES = { time: '23:30', date: '2027-02-06', 'datetime-local': '2027-02-06T13:00' }
http
  .createServer((request, response) => {
    const type = request.url.slice(1).split('?')[0]
    response.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><meta charset="utf-8"><form onsubmit="event.preventDefault(); window.sent = (window.sent || 0) + 1"><input id="t" type="${type}" value="${VALUES[type]}"><button>送る</button></form>`)
  })
  .listen(3998)

const send = async (method, path, body) => {
  const { value } = await (await fetch(`http://localhost:4545${path}`, { method, body: body && JSON.stringify(body) })).json()
  if (value?.error) throw new Error(`${path}: ${value.message}`)
  return value
}
const { sessionId, capabilities } = await send('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })
console.log(JSON.stringify(capabilities))
const base = `/session/${sessionId}`
const run = (script) => send('POST', `${base}/execute/sync`, { script, args: [] })
const look = () => run('const f = document.querySelector("#t"); return `値「${f.value}」badInput=${f.validity.badInput} valid=${f.checkValidity()} 送れた=${window.sent || 0}`')
const keys = (values) => send('POST', `${base}/actions`, { actions: [{ type: 'key', id: 'keys', actions: values.flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }] })
const press = async () => {
  const button = Object.values(await send('POST', `${base}/element`, { using: 'css selector', value: 'button' }))[0]
  await send('POST', `${base}/element/${button}/click`, {})
}
const [BACK, RIGHT] = ['\uE003', '\uE014']
for (const type of Object.keys(VALUES)) {
  const ways = {
    そのまま: async () => {},
    プログラムで空: () => run('document.querySelector("#t").value = ""'),
    キーで全部消す: async () => {
      await run('document.querySelector("#t").focus()')
      await keys(Array.from({ length: type === 'datetime-local' ? 6 : 3 }, () => [BACK, RIGHT]).flat())
    },
    キーで1つ消す: async () => {
      await run('document.querySelector("#t").focus()')
      await keys([BACK])
    },
    型を替えて空: () => run('const f = document.querySelector("#t"), { type } = f; f.type = "text"; f.value = ""; f.type = type'),
    はじめの値も空: () => run('const f = document.querySelector("#t"); f.value = ""; f.defaultValue = ""'),
  }
  let n = 0
  for (const [name, way] of Object.entries(ways)) {
    try {
      await send('POST', `${base}/url`, { url: `http://localhost:3998/${type}?${n++}` })
      await way()
      await press()
      console.log(`${type} ${name}: ${await look()}`)
    } catch (error) {
      console.log(`${type} ${name}: 失敗 ${error.message}`)
    }
  }
}
await send('DELETE', base)
process.exit(0)
