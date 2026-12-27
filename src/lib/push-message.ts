// 通知の配信元（Apple・Google など）へ渡す形を作る。中身の暗号化（RFC 8291）と、送り主の証明（VAPID、RFC 8292）。
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'

const CURVE = 'prime256v1'
/** 端末が一度に受け取る大きさ。中身は、これより短くする */
const RECORD_SIZE = 4096
const VAPID_LIFETIME_SECONDS = 12 * 60 * 60

/** 端末の鍵（どちらも base64url） */
export type PushKeys = { p256dh: string; auth: string }

const fromBase64 = (value: string) => Buffer.from(value, 'base64url')
const hkdf = (key: Buffer, salt: Buffer, info: Buffer | string, length: number) => Buffer.from(hkdfSync('sha256', key, salt, info, length))

/** 1回ごとに作る値。試しのときだけ、決まった値を渡す */
const oneTimeValues = () => ({ salt: randomBytes(16), privateKey: null as Buffer | null })

/** 端末だけが読める形にする */
export function encryptPush(text: string, { p256dh, auth }: PushKeys, { salt, privateKey } = oneTimeValues()): Buffer {
  const sender = createECDH(CURVE)
  if (privateKey) sender.setPrivateKey(privateKey)
  else sender.generateKeys()
  const [devicePublic, senderPublic] = [fromBase64(p256dh), sender.getPublicKey()]
  const key = hkdf(sender.computeSecret(devicePublic), fromBase64(auth), Buffer.concat([Buffer.from('WebPush: info\0'), devicePublic, senderPublic]), 32)
  const cipher = createCipheriv('aes-128-gcm', hkdf(key, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(key, salt, 'Content-Encoding: nonce\0', 12))
  const head = Buffer.alloc(21)
  salt.copy(head)
  head.writeUInt32BE(RECORD_SIZE, 16)
  head.writeUInt8(senderPublic.length, 20)
  // 最後の 0x02 は、続きが無いことの印
  return Buffer.concat([head, senderPublic, cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
}

/** 送り主の鍵。AUTH_SECRET から決まるので、保存しなくてよい */
function senderKeys() {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET が設定されていません')
  const keys = createECDH(CURVE)
  keys.setPrivateKey(Buffer.from(hkdfSync('sha256', secret, 'keion-circle-site', 'web-push', 32)))
  return keys
}

/** 端末が送り先を作るときに渡す、送り主の公開鍵 */
export const pushPublicKey = (): string => senderKeys().getPublicKey('base64url')

/** 送り主の証明。配信元ごとに作る */
export function vapidHeader(endpoint: string, contact: string, now: Date): string {
  const keys = senderKeys()
  const publicKey = keys.getPublicKey()
  const json = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${json({ typ: 'JWT', alg: 'ES256' })}.${json({ aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + VAPID_LIFETIME_SECONDS, sub: contact })}`
  const key = createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', d: keys.getPrivateKey('base64url'), x: publicKey.subarray(1, 33).toString('base64url'), y: publicKey.subarray(33).toString('base64url') },
  })
  const signature = sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  return `vapid t=${body}.${signature}, k=${publicKey.toString('base64url')}`
}
