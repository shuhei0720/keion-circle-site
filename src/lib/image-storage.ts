// 写真の保存先（Supabase Storage の avatars バケット）への操作。サーバーからだけ使う。
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { imagePublicBase } from '@/lib/storage-urls'

const BUCKET = 'avatars'

let client: SupabaseClient | null = null

function storage() {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    // サービスキーがあればそれを使う（バケットを「匿名では書き込めない」設定にできる）。無ければ従来どおり匿名キー
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !key) throw new Error('写真の保存先（Supabase）が設定されていません')
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  }
  return client.storage.from(BUCKET)
}

/** 写真を保存して、公開 URL を返す */
export async function saveImage(path: string, bytes: Uint8Array, contentType: string): Promise<string> {
  const { error } = await storage().upload(path, bytes, { contentType, upsert: false, cacheControl: '31536000' })
  if (error) throw new Error(`写真を保存できませんでした: ${error.message}`)
  return `${imagePublicBase()}/${path}`
}

/** 公開 URL から保存パスを取り出す。自分の保存先の URL でなければ null */
export function imagePathOf(url: string): string | null {
  const base = imagePublicBase()
  if (!base || !url.startsWith(`${base}/`)) return null
  const path = url.slice(base.length + 1).split('?')[0]
  return path && !path.includes('..') ? path : null
}

export async function deleteImage(url: string): Promise<void> {
  const path = imagePathOf(url)
  if (!path) return
  const { error } = await storage().remove([path])
  if (error) throw new Error(`写真を削除できませんでした: ${error.message}`)
}
