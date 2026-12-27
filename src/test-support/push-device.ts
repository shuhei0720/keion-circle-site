// 通知を受け取る端末の代役。ブラウザと同じように送り先の鍵を作り、届いた暗号を元に戻す（RFC 8291）。
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto'

export function createTestDevice(endpoint: string) {
  const keys = createECDH('prime256v1')
  const publicKey = keys.generateKeys()
  const auth = randomBytes(16)
  const derive = (key: Buffer, salt: Buffer, info: Buffer | string, length: number) => Buffer.from(hkdfSync('sha256', key, salt, info, length))
  return {
    /** ブラウザの PushSubscription.toJSON() と同じ形 */
    subscription: { endpoint, expirationTime: null, keys: { p256dh: publicKey.toString('base64url'), auth: auth.toString('base64url') } },
    /** 届いた中身を読む */
    open(body: Buffer): unknown {
      const salt = body.subarray(0, 16)
      const senderKey = body.subarray(21, 21 + body[20])
      const sealed = body.subarray(21 + body[20])
      const key = derive(keys.computeSecret(senderKey), auth, Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, senderKey]), 32)
      const decipher = createDecipheriv('aes-128-gcm', derive(key, salt, 'Content-Encoding: aes128gcm\0', 16), derive(key, salt, 'Content-Encoding: nonce\0', 12))
      decipher.setAuthTag(sealed.subarray(-16))
      const plain = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()])
      // 終わりの印（0x02）を外す
      return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString())
    },
  }
}
