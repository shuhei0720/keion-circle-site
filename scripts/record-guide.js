// 使い方のページ（/guide）と、ログインしていない人のトップの動画を撮り直す。見本のデータを入れた手元のサイトを、実際に動かして撮る。
// 動画は public/guide-clips/ に、長さと、どの手順が何秒から始まるかは、それぞれの clips.json に書き出す。
//
// 使い方（動画の変換に ffmpeg を使うので、先に入れておく）:
//   1. 撮影専用のデータベース keion_guide を手元に作り、DATABASE_URL と DIRECT_URL に指定して npx prisma db push
//   2. npm run dev:storage と npm run dev:ai を動かしておく（代役を使う設定は .env.example。YouTube・曲の検索・通知の分も要る）
//   3. 同じ DATABASE_URL で npm run build と npm run start
//   4. 同じ DATABASE_URL で node scripts/record-guide.js [撮る動画の名前…]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import { assertLocalDatabase } from './lib/assert-local-database.js'
import { PASSWORD, preparePictures, prepareVideo, pushSubscription, resetData } from './lib/guide-data.js'
import { SCENES as GUIDE_SCENES } from './lib/guide-scenes.js'
import { saveClip } from './lib/save-clip.js'
import { TOP_SCENES } from './lib/top-scenes.js'

dotenv.config({ path: '.env.local', quiet: true })
assertLocalDatabase(process.env.DATABASE_URL)
// 中身を全部消して入れ直すので、ふだん使っているデータベースでは動かさない
if (new URL(process.env.DATABASE_URL).pathname !== '/keion_guide') throw new Error('撮影専用のデータベース（keion_guide）を DATABASE_URL に指定してください')
// 見本の写真や動画も上げるので、外のサービスはどれも手元の代役だけにする。足りないと、失敗した画面が撮れてしまう
for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_R2_PUBLIC_URL', 'YOUTUBE_DEV_ENDPOINT', 'MUSIC_DEV_ENDPOINT', 'STUDIO_DEV_ENDPOINT', 'PUSH_DEV_ENDPOINT', 'ANTHROPIC_BASE_URL']) {
  if (!process.env[name]?.startsWith('http://localhost:')) throw new Error(`${name} に、手元の代役（npm run dev:storage・dev:ai）を指定してください`)
}

const SITE = 'http://localhost:3000'
const SCENES = { ...GUIDE_SCENES, ...TOP_SCENES }
const SIZE = { width: 375, height: 620 }
/** スマホで見ても文字がぼやけない細かさ */
const SCALE = 2
/** 撮る間隔（ミリ秒） */
const FRAME_MS = 100
/** 画面を送るときに、何枚に分けて撮るか */
const SCROLL_SHOTS = 8
/** 最後の画面を見せておく時間 */
const HOLD_MS = 2200

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 指で押した場所に付ける印と、題名の帯の波を隠して低くする指定 */
const OVERLAY = `
  .header-wave { display: none !important; }
  .site-header { min-height: 0 !important; padding-block: 8px !important; }
  #guide-tap { position: fixed; z-index: 99999; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%;
    background: rgba(226, 84, 60, 0.35); border: 3px solid #e2543c; pointer-events: none; opacity: 0; }
  #guide-tap.on { opacity: 1; transition: opacity 0.15s; }`
/** トップの動画には、題名の帯とメニューを写さない */
const BARE = '.site-header, .site-nav, .nav-string { display: none !important; }'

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
        if (!this.held) await (this.shot = this.shoot())
        await wait(Math.max(0, FRAME_MS - (Date.now() - at)))
      }
    })()
  }

  async shoot() {
    const at = Date.now()
    const data = await this.page.screenshot({ caret: 'initial' })
    // 前と同じ画面なら、撮った枚数を増やさない（前の画面を長く見せる）
    if (!this.frames.at(-1)?.data.equals(data)) this.frames.push({ data, at })
  }

  /** 決まった間隔で撮るのを休み、moves を1つ済ませるごとに撮る */
  async shootEach(moves) {
    this.held = true
    await this.shot
    try {
      for (const move of moves) {
        await move()
        await this.shoot()
      }
    } finally {
      this.held = false
    }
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
    const frames = this.frames.map(({ data, at }, i) => ({ data, ms: i + 1 < this.frames.length ? this.frames[i + 1].at - at : HOLD_MS }))
    const steps = this.steps.map(({ step, at }) => ({ step, at: at - start }))
    if (TOP_SCENES[name]) return saveClip(name, 'src/features/home/clips.json', frames, steps, Object.keys(TOP_SCENES))
    // install は、iPhone の画面の録画から作る（scripts/iphone/install-clip.js）
    return saveClip(name, 'src/features/guide/clips.json', frames, steps, [...Object.keys(GUIDE_SCENES), 'install'])
  }
}

/** 画面の操作。見る人が追えるように、押す場所に印を出してから、間をおいて押す */
function hands(page, recorder) {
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

  /** 見せたい場所が画面の中ほどに来るまで送る。down は、縦のどこを見せるか（0〜1）。ブラウザに送らせながら撮ると、上が白く抜けたこまが混ざる */
  async function show(target, position = 0.45, down = 0.5) {
    const box = await target.boundingBox()
    if (!box) return
    const distance = box.y + box.height * down - SIZE.height * position
    if (box.y > 70 && box.y + box.height < SIZE.height - 60) return
    const from = await page.evaluate(() => window.scrollY)
    const moves = Array.from({ length: SCROLL_SHOTS }, (_, i) => () => {
      const rest = 1 - (i + 1) / SCROLL_SHOTS
      return page.evaluate(
        (top) => new Promise((done) => {
          window.scrollTo({ top, behavior: 'instant' })
          requestAnimationFrame(() => requestAnimationFrame(done))
        }),
        from + distance * (1 - rest ** 3)
      )
    })
    await recorder.shootEach(moves)
    await wait(200)
  }
  async function tap(target, { after = 700, down = 0.5 } = {}) {
    await target.waitFor()
    await show(target, 0.45, down)
    const box = await target.boundingBox()
    const [x, y] = [box.x + box.width / 2, box.y + box.height * down]
    await mark(x, y)
    await wait(550)
    // 印を残すと、押したあとに出てきた別のボタンを押したように見える
    await Promise.all([page.touchscreen.tap(x, y), unmark()])
    await wait(150 + after)
  }
  async function type(target, text, down) {
    await tap(target, { after: 150, down })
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
  /** 押さずに、印だけを出す（押すとサイトの外へ出るもの）。across は、横のどこに出すか（0〜1） */
  async function point(target, across = 0.5) {
    await target.waitFor()
    await show(target)
    const box = await target.boundingBox()
    await mark(box.x + box.width * across, box.y + box.height / 2)
    await wait(1500)
    await unmark()
  }
  return { page, show, tap, type, choose, point, wait }
}

async function login(page, email) {
  await page.goto(`${SITE}/auth/signin`)
  await page.getByLabel('メールアドレス').fill(email)
  await page.getByLabel('パスワード', { exact: true }).fill(PASSWORD)
  await page.locator('main, .columns').getByRole('button', { name: 'ログイン', exact: true }).click()
  // トップの動画では、メニューを隠している
  await page.locator('.site-nav').getByText('マイページ', { exact: true }).waitFor({ state: 'attached' })
}

/** 通知の部品を代役にする。撮影用のブラウザは、本物の配信元につながらない */
function fakePush(page) {
  return page.addInitScript((subscription) => {
    const KEY = 'guide-push'
    const current = () => {
      const key = sessionStorage.getItem(KEY)
      return key ? { endpoint: subscription.endpoint, options: { applicationServerKey: Uint8Array.from(key.split(',').map(Number)).buffer }, toJSON: () => subscription, unsubscribe: async () => sessionStorage.removeItem(KEY) } : null
    }
    const subscribe = async ({ applicationServerKey }) => {
      sessionStorage.setItem(KEY, String(applicationServerKey))
      return current()
    }
    const registration = { pushManager: { getSubscription: async () => current(), subscribe }, getNotifications: async () => [] }
    const define = (target, name, value) => Object.defineProperty(target, name, { configurable: true, value })
    define(window, 'PushManager', class {})
    define(window, 'Notification', { permission: sessionStorage.getItem(KEY) ? 'granted' : 'default', requestPermission: async () => 'granted' })
    define(navigator, 'serviceWorker', { register: async () => registration, ready: Promise.resolve(registration), getRegistration: async () => registration })
  }, pushSubscription())
}

async function main() {
  const chosen = process.argv.slice(2)
  const unknown = chosen.filter((name) => !SCENES[name])
  if (unknown.length > 0) throw new Error(`知らない動画です: ${unknown.join('、')}（${Object.keys(SCENES).join('、')}）`)
  const prisma = new PrismaClient()
  const pictures = await preparePictures(fs.mkdtempSync(path.join(os.tmpdir(), 'guide-')))
  const video = prepareVideo(pictures.files)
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
      const data = { ...(await resetData(prisma, pictures.urls)), files: pictures.files, pictureUrls: pictures.urls, video }
      await scene.prepare?.(prisma, data)
      const phone = { viewport: SIZE, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', baseURL: SITE }
      const context = await browser.newContext(phone)
      // ホームの上の「通知: 未設定」は、設定が済んだ人には出ない
      if (!scene.newPhone) await context.addCookies([{ name: 'setup-later', value: '1', url: SITE }])
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      if (scene.newPhone) await fakePush(page)
      await page.addInitScript((css) => {
        const add = () => document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }))
        if (document.head) add()
        else document.addEventListener('DOMContentLoaded', add)
      }, TOP_SCENES[name] ? OVERLAY + BARE : OVERLAY)
      /** 見えない所でログインし、撮っている画面をログイン済みにする */
      const signIn = async (email) => {
        const hidden = await browser.newContext(phone)
        await login(await hidden.newPage(), email)
        await context.addCookies(await hidden.cookies())
        await hidden.close()
      }
      if (scene.as) await login(page, scene.as)
      await scene.setup?.(page)
      await page.goto(scene.from(data))
      await page.waitForLoadState('networkidle')
      const recorder = new Recorder(page)
      await recorder.start()
      try {
        await wait(900)
        // 紹介の動画には、手順の番号が無い
        if (TOP_SCENES[name]) recorder.mark(1)
        await scene.play({ ...hands(page, recorder), signIn, step: (step) => recorder.mark(step) }, data)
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
