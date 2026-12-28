// record-install.js の録画を、使い方の動画（install）にする。待ち時間を詰め、押す場所に印を付けて、押す所が入るように切り出す。
//
// 使い方: node scripts/iphone/install-clip.js <録画の入ったフォルダ> <押した秒…>
// 押した秒は、install.mov を見て、画面が変わり始める直前の秒を、押した順に並べる（録画の時計は install.json の時刻とずれる）。
// 押す前に、文字のカーソルが点滅しているだけの間があるときは、63.5-79.9 のように書くと、その間を飛ばす
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { saveClip } from '../lib/save-clip.js'

/** iPhone の画面の幅と高さ（座標の単位） */
const PHONE = { width: 402, height: 874 }
/** ほかの使い方の動画と同じ大きさ */
const CLIP = { width: 750, height: 1240 }
const SCALE = CLIP.width / PHONE.width
/** 画面が止まっている間は、ここまで詰める（ミリ秒） */
const STILL_MS = 250
/** 押してから次の画面が出そろうまでは、長くてもここまでに速める */
const CHANGE_MS = 1800
/** 押す前に、画面を読む時間と、印を出しておく時間 */
const READ_MS = 1300
const MARK_MS = 550
const HOLD_MS = 2200
/** 切り出す場所を上下に動かすときの、枚数と1枚の時間 */
const PAN = { shots: 8, ms: 40 }
/** 使い方の手順の数（src/features/guide/guide.content.ts の install） */
const LAST_STEP = 4
const DOT = Buffer.from('<svg width="88" height="88"><circle cx="44" cy="44" r="41" fill="#e2543c" fill-opacity="0.35" stroke="#e2543c" stroke-width="6"/></svg>')

const [folder, ...seconds] = process.argv.slice(2)
const events = JSON.parse(fs.readFileSync(path.join(folder, 'install.json'), 'utf8'))
const presses = seconds.map((text) => text.split('-').map(Number)).map(([ready, pressed = ready]) => ({ ready, pressed }))
if (events.at(-1)?.step !== LAST_STEP) throw new Error('最後まで撮れていない録画です')
if (presses.length !== events.length) throw new Error(`押した秒を、${events.length}個並べてください: ${events.map(({ step, name }) => `${step}.${name}`).join('、')}`)
const order = presses.flatMap(({ ready, pressed }) => [ready, pressed])
if (!order.every((at, i) => at >= (order[i - 1] ?? 0))) throw new Error('押した秒が、早い順に並んでいません')

const movie = path.join(folder, 'install.mov')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'install-clip-'))
// 画面が変わったこまだけが入っている録画なので、こまの間を埋めずに取り出す
execFileSync('ffmpeg', ['-loglevel', 'error', '-i', movie, '-vf', `scale=${CLIP.width}:-2,setpts=N/FR/TB`, '-fps_mode', 'passthrough', path.join(work, '%05d.png')])
const times = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', movie], { encoding: 'utf8' }).split('\n').map(parseFloat).filter(Number.isFinite)
if (fs.readdirSync(work).length !== times.length) throw new Error('取り出したこまの数が、録画と合わない')
const shots = times.map((at, i) => ({ at, file: path.join(work, `${String(i + 1).padStart(5, '0')}.png`) }))

/** 押す所が、縦のまん中に近づくように切り出したときの、上の端 */
const topOf = (y) => Math.floor(Math.min(Math.max(y * SCALE - CLIP.height / 2, 0), PHONE.height * SCALE - CLIP.height))
/** 切り出す。y を渡すと、その場所に印を付ける */
async function cut(file, top, press) {
  const image = sharp(file).extract({ left: 0, top: Math.round(top), ...CLIP })
  if (press) image.composite([{ input: DOT, left: Math.round(press.x * SCALE) - 44, top: Math.round(press.y * SCALE - top) - 44 }])
  // 印のあるこまだけ透明の情報が付くと、つなぐときに、その前後のこまが抜ける
  return image.removeAlpha().png().toBuffer()
}

const frames = []
const marks = []
let total = 0
const add = (data, ms) => {
  frames.push({ data, ms })
  total += ms
}

let top = topOf(events[0].y)
for (let i = 0; i <= events.length; i++) {
  const next = events[i]
  const part = shots.filter(({ at }) => at > (i === 0 ? presses[0].ready - 1 : presses[i - 1].pressed) && (!next || at <= presses[i].ready))
  // はじめの画面は、動き出す前の1枚だけでよい
  const last = part.at(-1) ?? shots.findLast(({ at }) => at <= presses[i].ready)
  if (i > 0) {
    const shown = part.slice(1).map(({ at }, k) => Math.min((at - part[k].at) * 1000, STILL_MS))
    const speed = Math.min(1, CHANGE_MS / shown.reduce((sum, ms) => sum + ms, 0))
    for (const [k, ms] of shown.entries()) add(await cut(part[k].file, top), ms * speed)
  }
  const goal = next ? topOf(next.y) : 0
  for (let k = 1; goal !== top && k <= PAN.shots; k++) add(await cut(last.file, goal + (top - goal) * (1 - k / PAN.shots) ** 3), PAN.ms)
  top = goal
  if (!next) {
    add(await cut(last.file, top), HOLD_MS)
    break
  }
  // 同じ手順の中で2回押すときは、はじめの1回だけを頭にする
  if (marks.at(-1)?.step !== next.step) marks.push({ step: next.step, at: total })
  add(await cut(last.file, top), READ_MS)
  add(await cut(last.file, top, next), MARK_MS)
}
await saveClip('install', 'src/features/guide/clips.json', frames, marks)
fs.rmSync(work, { recursive: true })
