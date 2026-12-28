import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const OUT = 'public/guide-clips'
/** 本物の端末のための形式と、それを持たないブラウザのための形式 */
const FORMATS = {
  mp4: ['-c:v', 'libx264', '-crf', '26', '-preset', 'veryslow', '-tune', 'animation', '-movflags', '+faststart'],
  webm: ['-c:v', 'libvpx-vp9', '-crf', '40', '-b:v', '0', '-row-mt', '1'],
}

/**
 * 撮った画面を、使い方の動画にして書き出す。長さと、どの手順が何秒から始まるかは、一覧に書く
 * @param {string} name 動画の名前
 * @param {string} indexFile 一覧（clips.json）
 * @param {{ data: Buffer, ms: number }[]} frames 画面（PNG）と、見せておく時間
 * @param {{ step: number, at: number }[]} marks 手順の番号と、始まる時刻（ミリ秒）
 * @param {string[]} [names] 一覧に残す動画。並びもこの順にする。渡さなければ、ほかの動画には触らない
 */
export async function saveClip(name, indexFile, frames, marks, names) {
  fs.mkdirSync(OUT, { recursive: true })
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-clip-'))
  frames.forEach((frame, i) => fs.writeFileSync(path.join(folder, `${i}.png`), frame.data))
  // 最後の絵は、もう一度書かないと、見せておく時間が効かない
  const list = frames.map(({ ms }, i) => `file '${i}.png'\nduration ${ms / 1000}`).join('\n') + `\nfile '${frames.length - 1}.png'\n`
  fs.writeFileSync(path.join(folder, 'list.txt'), list)
  // 1つ目の手順は、動画のはじめから
  const steps = marks.map(({ step, at }, index) => ({ step, at: index === 0 ? 0 : Math.round(at / 100) / 10 }))
  // 手順の頭にすぐ飛べるように、そこを区切りの絵にする
  const cuts = steps.map(({ at }) => at).join(',')
  const sizes = Object.entries(FORMATS).map(([extension, options]) => {
    const file = path.join(OUT, `${name}.${extension}`)
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(folder, 'list.txt'), '-vf', 'fps=20,format=yuv420p', '-g', '60', '-force_key_frames', cuts, ...options, '-an', file])
    return `${extension} ${Math.round(fs.statSync(file).size / 1024)}KB`
  })
  // 動かす前に見せる、止まった絵
  await sharp(frames[0].data).webp({ quality: 82 }).toFile(path.join(OUT, `${name}.webp`))
  fs.rmSync(folder, { recursive: true })
  const seconds = Math.round(frames.reduce((sum, { ms }) => sum + ms, 0) / 100) / 10
  // 中身が変わったら URL も変わるように、印を付ける
  const version = crypto.createHash('sha256').update(fs.readFileSync(path.join(OUT, `${name}.mp4`))).digest('hex').slice(0, 8)
  const index = { ...(fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : {}), [name]: { version, seconds, steps } }
  const kept = (names ?? Object.keys(index)).filter((key) => index[key])
  fs.writeFileSync(indexFile, `${JSON.stringify(Object.fromEntries(kept.map((key) => [key, index[key]])), null, 2)}\n`)
  console.log(`${name}: ${frames.length}枚 ${seconds}秒 ${sizes.join(' ')} 手順 ${steps.map(({ step, at }) => `${step}@${at}`).join(' ')}`)
}
