// データベースに入れる秘密の値（外部サービスの鍵）の暗号化と、元の値を隠したまま見分けるためのハッシュ。
// データベースの中身だけが漏れても、鍵として使えないようにする。
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto'

const VERSION = 'v1'

/** 用途ごとに別の鍵にする（ほかの用途の暗号文を、取り違えて使えないように） */
function keyFor(purpose: string): Buffer {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET が設定されていません')
  return Buffer.from(hkdfSync('sha256', secret, 'keion-circle-site', purpose, 32))
}

export function sealSecret(plain: string, purpose: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyFor(purpose), iv)
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.')
}

/** 元の値に戻す。書き換えられている・AUTH_SECRET が変わっているなど、戻せなければ null */
export function openSecret(sealed: string, purpose: string): string | null {
  const [version, iv, tag, body] = sealed.split('.')
  if (version !== VERSION || !iv || !tag || !body) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyFor(purpose), Buffer.from(iv, 'base64url'), { authTagLength: 16 })
    decipher.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** 元の値を隠したまま、同じ値かどうかだけを見分けるためのもの。鍵を混ぜるので、数の限られた値（IP アドレスなど）でも、総当たりで戻せない */
export function keyedHash(value: string, purpose: string): string {
  return createHmac('sha256', keyFor(purpose)).update(value).digest('hex')
}
