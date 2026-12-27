// 使い方のページ（/guide）の動画（GIF）を撮り直す。見本のデータを入れた手元のサイトを、実際に動かして撮る。
//
// 使い方:
//   1. 撮影専用のデータベース keion_guide を手元に作り、DATABASE_URL と DIRECT_URL に指定して npx prisma db push
//   2. npm run dev:storage と npm run dev:ai を動かしておく（AI の代役を使う設定は .env.example）
//   3. 同じ DATABASE_URL で npm run build と npm run start
//   4. 同じ DATABASE_URL で node scripts/record-guide.js [撮る動画の名前…]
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

const SITE = 'http://localhost:3000'
const OUT = 'src/features/guide/images'
const SIZE = { width: 375, height: 620 }
/** スマホで見ても文字がぼやけない細かさ */
const SCALE = 1.6
/** 撮る間隔（ミリ秒） */
const FRAME_MS = 100
/** 最後の画面を見せておく時間 */
const HOLD_MS = 2200

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 指で押した場所に付ける印と、題名の帯の写真の場所を詰める指定 */
const OVERLAY = `
  .header-photo { display: none !important; }
  .site-header { min-height: 0 !important; padding-bottom: 8px !important; }
  #guide-tap { position: fixed; z-index: 99999; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%;
    background: rgba(226, 84, 60, 0.35); border: 3px solid #e2543c; pointer-events: none; opacity: 0; transition: opacity 0.15s; }
  #guide-tap.on { opacity: 1; }`

class Recorder {
  constructor(page) {
    this.page = page
    this.frames = []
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

  async save(name) {
    const buffers = this.frames.map((frame) => frame.data)
    const delay = this.frames.map((frame, i) => (i + 1 < this.frames.length ? this.frames[i + 1].at - frame.at : HOLD_MS))
    const gif = path.join(OUT, `${name}.gif`)
    await sharp(buffers, { join: { animated: true } }).gif({ delay, loop: 0, colours: 64, dither: 0, effort: 8, interFrameMaxError: 6 }).toFile(gif)
    // 動かす前に見せる、止まった絵
    await sharp(buffers[0]).webp({ quality: 82 }).toFile(path.join(OUT, `${name}.webp`))
    const seconds = delay.reduce((sum, ms) => sum + ms, 0) / 1000
    console.log(`${name}: ${buffers.length}枚 ${seconds.toFixed(1)}秒 ${Math.round(fs.statSync(gif).size / 1024)}KB`)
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
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      await page.addInitScript((css) => {
        const add = () => document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }))
        if (document.head) add()
        else document.addEventListener('DOMContentLoaded', add)
      }, OVERLAY)
      // 題名の帯の写真には部員が写っている。このページはだれでも見られるので、読み込ませない
      await page.route('**/band-*', (route) => route.abort())
      page.on('dialog', (dialog) => dialog.accept())
      await login(page, scene.as)
      await page.goto(scene.from(data))
      await page.waitForLoadState('networkidle')
      const recorder = new Recorder(page)
      await recorder.start()
      try {
        await wait(900)
        await scene.play(hands(page), { ...data, files: pictures.files })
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
