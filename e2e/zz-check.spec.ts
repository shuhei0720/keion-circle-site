import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { seek as measure, WAYS } from '../scripts/iphone/zz-seek.mjs'
import { test } from './test'

const FILES = {
  'iphone-spatial.mov': ['./fixtures/iphone-spatial.mov', 'video/quicktime'],
  'clip.mp4': ['./fixtures/clip.mp4', 'video/mp4'],
  'attendance.mp4': ['../public/guide-clips/attendance.mp4', 'video/mp4'],
  'attendance.webm': ['../public/guide-clips/attendance.webm', 'video/webm'],
}

const seek = measure as (way: { url: string; cross?: boolean; asBlob?: boolean }) => Promise<string>

async function put(name: string, [file, type]: string[]) {
  const s3 = new S3Client({ region: 'auto', endpoint: process.env.R2_ENDPOINT, forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED', credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY! } })
  const Key = `videos/${Date.now()}-${name}`
  await s3.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key, Body: readFileSync(fileURLToPath(new URL(file, import.meta.url))), ContentType: type }))
  return `${process.env.NEXT_PUBLIC_R2_PUBLIC_URL}/${Key}`
}

for (const [name, file] of Object.entries(FILES)) {
  test(`測る: ${name}`, async ({ page, browser }) => {
    test.setTimeout(280_000)
    console.log(`【${browser.browserType().name()} ${browser.version()}】`)
    page.on('response', async (response) => {
      if (response.url().includes('/videos/')) console.log(`   通信 ${response.status()} range=${(await response.request().allHeaders()).range} → ${(await response.allHeaders())['content-range']}`)
    })
    await page.goto('/auth/signin')
    const place = await put(name, file)
    for (const [label, way] of Object.entries(WAYS)) {
      console.log(`${name} 保存先・${label}: ${await page.evaluate(seek, { url: `${place}?${label}`, cross: true, ...way })}`)
      console.log(`${name} 端末・${label}: ${await page.evaluate(seek, { url: `${place}?${label}b`, asBlob: true, ...way })}`)
    }
    console.log(`${name} 保存先・cross なし: ${await page.evaluate(seek, { url: `${place}?x` })}`)
  })
}
