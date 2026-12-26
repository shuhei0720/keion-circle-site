// 写真の保存先（Supabase Storage の avatars バケット）への操作。サーバーからだけ使う。
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { AppError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { imagePublicBase } from '@/lib/storage-urls'

const BUCKET = 'avatars'

let client: SupabaseClient | null = null

/**
 * 設定から鍵を読む。貼り間違い（伏せ字の「•」や改行が混ざったもの）は使わない。
 * そのまま渡すと、通信を始める前に失敗し、そのエラー文に鍵の中身が入ることがある。
 */
function readKey(name: string, value: string | undefined): string | null {
  const key = value?.trim()
  if (!key) return null
  if (/^[\w.-]+$/.test(key)) return key
  log.error('imageStorage.key', new Error(`${name} に、鍵には使わない文字が混ざっています。貼り直してください`))
  return null
}

function storage() {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    // サービスキーがあればそれを使う（バケットを「匿名では書き込めない」設定にできる）。無ければ従来どおり匿名キー
    const key =
      readKey('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY) ?? readKey('NEXT_PUBLIC_SUPABASE_ANON_KEY', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    if (!url || !key) {
      log.error('imageStorage.settings', new Error('写真の保存先（Supabase）の URL か、使える鍵がありません'))
      throw new AppError('写真を保存できませんでした。保存先が設定されていません。サイト管理者に連絡してください。')
    }
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  }
  return client.storage.from(BUCKET)
}

/** 写真を保存して、公開 URL を返す */
export async function saveImage(path: string, bytes: Uint8Array, contentType: string): Promise<string> {
  const { error } = await storage().upload(path, bytes, { contentType, upsert: false, cacheControl: '31536000' })
  if (error) {
    // Supabase は、ほとんどの失敗を HTTP の 400 で返し、本当の番号を本文（statusCode）に入れる
    const { status, statusCode } = error as { status?: number; statusCode?: string }
    const reason = Number(statusCode) || status
    // 鍵が違う・書き込みが許されていないときは、やり直しても通らないので、そうと分かるように伝える
    if (reason === 401 || reason === 403) {
      log.error('imageStorage.save', error, { status: reason })
      throw new AppError(`写真を保存できませんでした。保存先に断られました（${reason}）。サイト管理者に連絡してください。`)
    }
    throw new Error(`写真を保存できませんでした: ${error.message}`)
  }
  return `${imagePublicBase()}/${path}`
}

/** 公開 URL から保存パスを取り出す。自分の保存先の URL でなければ null */
export function imagePathOf(url: string): string | null {
  const base = imagePublicBase()
  if (!base || !url.startsWith(`${base}/`)) return null
  const path = url.slice(base.length + 1).split('?')[0]
  return path && !path.includes('..') ? path : null
}

/** 自分の保存先の写真を読む */
export async function readImage(url: string): Promise<Uint8Array> {
  const path = imagePathOf(url)
  if (!path) throw new Error('自分の保存先の写真ではありません')
  const response = await fetch(`${imagePublicBase()}/${path}`, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`写真を読めませんでした: ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

/** 写真が保存先に残っているか */
export async function hasImage(url: string): Promise<boolean> {
  const path = imagePathOf(url)
  if (!path) return false
  // 配信の控え（キャッシュ）に残っている分で「ある」と答えないように、毎回違う URL で聞く
  const response = await fetch(`${imagePublicBase()}/${path}?check=${Date.now()}`, { method: 'HEAD', signal: AbortSignal.timeout(10_000) })
  // Supabase は、無い写真に 400 を返す
  if (response.status === 400 || response.status === 404) return false
  if (!response.ok) throw new Error(`写真の有無を確かめられませんでした: ${response.status}`)
  return true
}

export async function deleteImage(url: string): Promise<void> {
  const path = imagePathOf(url)
  if (!path) return
  const { data, error } = await storage().remove([path])
  if (error) throw new Error(`写真を削除できませんでした: ${error.message}`)
  // 消す許可が無いときも、もともと無いときも、エラーにならず空で返る。消え残りに気づけるように記録する
  if (data.length === 0) log.warn('imageStorage.nothingDeleted', { path })
}
