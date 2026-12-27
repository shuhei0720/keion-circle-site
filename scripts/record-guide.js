// 使い方のページ（/guide）の動画を撮り直す。見本のデータを入れた手元のサイトを、実際に動かして撮る。
// 動画は public/guide-clips/ に、どの手順が何秒から始まるかは src/features/guide/clips.json に書き出す。
//
// 使い方（動画の変換に ffmpeg を使うので、先に入れておく）:
//   1. 撮影専用のデータベース keion_guide を手元に作り、DATABASE_URL と DIRECT_URL に指定して npx prisma db push
//   2. npm run dev:storage と npm run dev:ai を動かしておく（AI の代役を使う設定は .env.example）
//   3. 同じ DATABASE_URL で npm run build と npm run start
//   4. 同じ DATABASE_URL で node scripts/record-guide.js [撮る動画の名前…]
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import sharp from 'sharp'
import { assertLocalDatabase } from './lib/assert-local-database.js'
import { PASSWORD, preparePictures, resetData } from './lib/guide-data.js'
import { SCENES } from './lib/guide-scenes.js'

dotenv.config({ path: '.env.local', quiet: true })
assertLocalDatabase(process.env.DATABASE_URL)
// 中身を全部消して入れ直すので、ふだん使っているデータベースでは動かさない
if (new URL(process.env.DATABASE_URL).pathname !== '/keion_guide') throw new Error('撮影専用のデータベース（keion_guide）を DATABASE_URL に指定してください')
// 見本の写真も上げるので、写真の保存先も手元の代役だけにする
if (new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname !== 'localhost') throw new Error('NEXT_PUBLIC_SUPABASE_URL に、手元の代役（npm run dev:storage）を指定してください')

const SITE = 'http://localhost:3000'
const OUT = 'public/guide-clips'
const INDEX = 'src/features/guide/clips.json'
const SIZE = { width: 375, height: 620 }
/** スマホで見ても文字がぼやけない細かさ */
const SCALE = 2
/** 撮る間隔（ミリ秒） */
const FRAME_MS = 100
/** 最後の画面を見せておく時間 */
const HOLD_MS = 2200
/** 本物の端末のための形式と、それを持たないブラウザのための形式 */
const FORMATS = {
  mp4: ['-c:v', 'libx264', '-crf', '26', '-preset', 'veryslow', '-tune', 'animation', '-movflags', '+faststart'],
  webm: ['-c:v', 'libvpx-vp9', '-crf', '40', '-b:v', '0', '-row-mt', '1'],
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 指で押した場所に付ける印と、題名の帯の波を隠して低くする指定 */
const OVERLAY = `
  .header-wave { display: none !important; }
  .site-header { min-height: 0 !important; padding-block: 8px !important; }
  #guide-tap { position: fixed; z-index: 99999; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%;
    background: rgba(226, 84, 60, 0.35); border: 3px solid #e2543c; pointer-events: none; opacity: 0; transition: opacity 0.15s; }
  #guide-tap.on { opacity: 1; }`

class Recorder {
  constructor(page) {
    this.page = page
    this.frames = []
    this.steps = []
    this.running = false
  }

  async start() {
    this.running = true
    this.loop = (async () => {
      while (this.running) {
        const at = Date.now()
        const data = await this.page.screenshot({ caret: 'initial' })
        // 前と同じ画面なら、撮った枚数を増やさない（前の画面を長く見せる）
        if (!this.frames.at(-1)?.data.equals(data)) this.frames.push({ data, at })
        await wait(Math.max(0, FRAME_MS - (Date.now() - at)))
      }
    })()
  }

  async stop() {
    await wait(300)
    this.running = false
    await this.loop
    this.endedAt = Date.now()
  }

  /** ここから、使い方のページの何番目の手順が始まるか */
  mark(step) {
    this.steps.push({ step, at: Date.now() })
  }

  async save(name) {
    const start = this.frames[0].at
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-clip-'))
    const shown = this.frames.map((frame, i) => (i + 1 < this.frames.length ? this.frames[i + 1].at - frame.at : HOLD_MS))
    this.frames.forEach((frame, i) => fs.writeFileSync(path.join(folder, `${i}.png`), frame.data))
    // 最後の絵は、もう一度書かないと、見せておく時間が効かない
    const list = shown.map((ms, i) => `file '${i}.png'\nduration ${ms / 1000}`).join('\n') + `\nfile '${shown.length - 1}.png'\n`
    fs.writeFileSync(path.join(folder, 'list.txt'), list)
    // 1つ目の手順は、動画のはじめから
    const steps = this.steps.map(({ step, at }, index) => ({ step, at: index === 0 ? 0 : Math.round((at - start) / 100) / 10 }))
    // 手順の頭にすぐ飛べるように、そこを区切りの絵にする
    const cuts = steps.map(({ at }) => at).join(',')
    const sizes = Object.entries(FORMATS).map(([extension, options]) => {
      const file = path.join(OUT, `${name}.${extension}`)
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(folder, 'list.txt'), '-vf', 'fps=20,format=yuv420p', '-g', '60', '-force_key_frames', cuts, ...options, '-an', file])
      return `${extension} ${Math.round(fs.statSync(file).size / 1024)}KB`
    })
    // 動かす前に見せる、止まった絵
    await sharp(this.frames[0].data).webp({ quality: 82 }).toFile(path.join(OUT, `${name}.webp`))
    fs.rmSync(folder, { recursive: true })
    const seconds = Math.round(shown.reduce((sum, ms) => sum + ms, 0) / 100) / 10
    // 中身が変わったら URL も変わるように、印を付ける
    const version = crypto.createHash('sha256').update(fs.readFileSync(path.join(OUT, `${name}.mp4`))).digest('hex').slice(0, 8)
    const index = { ...(fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, 'utf8')) : {}), [name]: { version, seconds, steps } }
    fs.writeFileSync(INDEX, `${JSON.stringify(Object.fromEntries(Object.keys(SCENES).flatMap((key) => (index[key] ? [[key, index[key]]] : []))), null, 2)}\n`)
    console.log(`${name}: ${this.frames.length}枚 ${seconds}秒 ${sizes.join(' ')} 手順 ${steps.map(({ step, at }) => `${step}@${at}`).join(' ')}`)
  }
}

/** 画面の操作。見る人が追えるように、押す場所に印を出してから、間をおいて押す */
function hands(page) {
  const mark = (x, y) =>
    page.evaluate(
      ([left, top]) => {
        const dot = document.getElementById('guide-tap') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'guide-tap' }))
        dot.style.left = `${left}px`
        dot.style.top = `${top}px`
        dot.classList.add('on')
      },
      [x, y]
    )
  const unmark = () => page.evaluate(() => document.getElementById('guide-tap')?.classList.remove('on')).catch(() => undefined)

  /** 見せたい場所が画面の中ほどに来るまで、なめらかに送る */
  async function show(target, position = 0.45) {
    const box = await target.boundingBox()
    if (!box) return
    const distance = box.y + box.height / 2 - SIZE.height * position
    if (box.y > 70 && box.y + box.height < SIZE.height - 60) return
    await page.evaluate((top) => window.scrollBy({ top, behavior: 'smooth' }), distance)
    await wait(700)
  }
  async function tap(target, { after = 700 } = {}) {
    await target.waitFor()
    await show(target)
    const box = await target.boundingBox()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await mark(x, y)
    await wait(550)
    await page.touchscreen.tap(x, y)
    await wait(150)
    await unmark()
    await wait(after)
  }
  async function type(target, text) {
    await tap(target, { after: 150 })
    await target.pressSequentially(text, { delay: 70 })
    await wait(400)
  }
  /** 選ぶ欄。一覧はスマホの部品で写らないので、印を出してから、選んだ状態にする */
  async function choose(target, label) {
    await target.waitFor()
    await show(target)
    const box = await target.boundingBox()
    await mark(box.x + box.width / 2, box.y + box.height / 2)
    await wait(550)
    await unmark()
    await target.selectOption({ label })
    await wait(800)
  }
  return { page, show, tap, type, choose, wait }
}

async function login(page, email) {
  await page.goto(`${SITE}/auth/signin`)
  await page.getByLabel('メールアドレス').fill(email)
  await page.getByLabel('パスワード', { exact: true }).fill(PASSWORD)
  await page.locator('main, .columns').getByRole('button', { name: 'ログイン', exact: true }).click()
  await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'マイページ' }).waitFor()
}

async function main() {
  const chosen = process.argv.slice(2)
  const unknown = chosen.filter((name) => !SCENES[name])
  if (unknown.length > 0) throw new Error(`知らない動画です: ${unknown.join('、')}（${Object.keys(SCENES).join('、')}）`)
  fs.mkdirSync(OUT, { recursive: true })
  const prisma = new PrismaClient()
  const pictures = await preparePictures(fs.mkdtempSync(path.join(os.tmpdir(), 'guide-')))
  // 別の場所に入っている Chromium を使うときは、E2E と同じ環境変数で指定する
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    // 日付の入力欄やファイルを選ぶボタンを、日本語で出す
    args: ['--lang=ja-JP'],
    env: { ...process.env, LANGUAGE: 'ja', LANG: 'ja_JP.UTF-8' },
  })
  try {
    for (const name of chosen.length > 0 ? chosen : Object.keys(SCENES)) {
      const scene = SCENES[name]
      const data = await resetData(prisma, pictures.urls)
      await scene.prepare?.(prisma, data)
      const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', baseURL: SITE })
      // ホームの上の「通知: 未設定」は、設定が済んだ人には出ない
      await context.addCookies([{ name: 'setup-later', value: '1', url: SITE }])
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      await page.addInitScript((css) => {
        const add = () => document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }))
        if (document.head) add()
        else document.addEventListener('DOMContentLoaded', add)
      }, OVERLAY)
      page.on('dialog', (dialog) => dialog.accept())
      await login(page, scene.as)
      await page.goto(scene.from(data))
      await page.waitForLoadState('networkidle')
      const recorder = new Recorder(page)
      await recorder.start()
      try {
        await wait(900)
        await scene.play({ ...hands(page), step: (step) => recorder.mark(step) }, { ...data, files: pictures.files })
      } finally {
        // 途中で失敗したときも、撮るのを止めてからブラウザを閉じる
        await recorder.stop()
      }
      await recorder.save(name)
      await context.close()
    }
  } finally {
    await browser.close()
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
