// ローカル開発・E2E 用の、スタジオの予約サイトの代役（scripts/dev-storage.js から使う）。
//   スタジオル    GET /studios/studiol/shop/<店>、POST /studios/studiol/get_schedule_shop
//   スタジオ246   GET /studios/246/reserve/?si=<店>&ymd=<日>、POST /studios/246/reserve/ajax/ajax_timeline_sp_contents.php
// 店ごとに、決まった空きを返す。どの日も同じ。本物と同じく、店のページで受け取った Cookie と印が無いと断る。

const TOKEN = 'dev-studio-token'
const COOKIE = 'dev_studio=1'

/** 空いている時間帯 [始まり, 終わり]（時）。書いていない店は、朝から夜まで空き */
const OPEN = {
  'studiol/682': [[10, 15]], // 15時まで
  'studiol/674': [], // 枠が1つも無い（受付前か満室）
  '246/11': [[9, 12], [14, 15], [18, 22]], // 昼は、間の1時間だけ空き
}
const ALL_DAY = [[9, 23]]
/** この店は、混んでいるときの本物と同じく断る */
const REFUSED = 'studiol/675'

const pad = (n) => String(n).padStart(2, '0')
const page = (body) => ({ status: 200, body, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': `${COOKIE}; Path=/; HttpOnly` } })

/** 30分ごとの空き枠。埋まっている枠は入れない */
function studiolSlots(no, day) {
  return (OPEN[`studiol/${no}`] ?? ALL_DAY).flatMap(([from, to]) =>
    Array.from({ length: (to - from) * 2 }, (_, i) => ({
      title: '架空の料金',
      className: 'sche-pub',
      roomId: 1,
      start: `${day} ${pad(from + Math.floor(i / 2))}:${i % 2 ? '30' : '00'}:00`,
    })),
  )
}

/** 1時間ごとの枠の表。続けて使える時間が書いてある */
function table246(no, day) {
  const open = OPEN[`246/${no}`] ?? ALL_DAY
  return Array.from({ length: 15 }, (_, i) => i + 9)
    .map((hour) => {
      const end = open.find(([from, to]) => from <= hour && hour < to)?.[1]
      const hours = end ? Array.from({ length: end - hour }, (_, i) => i + 1).join(',') : ''
      return `<td class='time' data-date='${day}' data-time='${pad(hour)}:00' data-possible_times='${hours}' state='${end ? 'posi' : 'full'}'></td>`
    })
    .join('\n')
}

/** @param {import('node:http').IncomingMessage} req @param {URL} url @param {string} text 送られてきた本文 */
export function answerDevStudios(req, url, text) {
  const [, site, ...rest] = url.pathname.split('/').filter(Boolean)
  const form = new URLSearchParams(text)
  const refused = { status: 419, body: 'expired', headers: {} }
  const known = (req.headers.cookie ?? '').includes(COOKIE)
  if (site === 'studiol' && rest[0] === 'shop') {
    if (`studiol/${rest[1]}` === REFUSED) return { status: 503, body: 'busy', headers: {} }
    return page(`<ul><li class="room" room-id="1" startTime="0" maxnum="99"></li></ul><script>$.ajax({ data: { '_token' : '${TOKEN}' } })</script>`)
  }
  if (site === 'studiol' && rest[0] === 'get_schedule_shop') {
    if (!known || form.get('_token') !== TOKEN) return refused
    return { status: 200, body: JSON.stringify(studiolSlots(form.get('shop_id'), form.get('start').slice(0, 10))), headers: { 'Content-Type': 'application/json' } }
  }
  if (site === '246' && rest.join('/') === 'reserve') return page('<html><body>予約</body></html>')
  if (site === '246' && rest.join('/') === 'reserve/ajax/ajax_timeline_sp_contents.php') {
    if (!known) return refused
    return { status: 200, body: `<table><tr>${table246(form.get('si'), form.get('date'))}</tr></table>`, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  }
  return { status: 404, body: 'not found', headers: {} }
}
