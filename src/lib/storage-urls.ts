// 写真・動画の保存先の公開 URL。アップロードされた URL が自分の保存先のものかを確かめるのに使う。

/** 写真（Supabase Storage の avatars バケット）の公開 URL の先頭。未設定なら空文字 */
export function imagePublicBase(): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '')
  return base ? `${base}/storage/v1/object/public/avatars` : ''
}

/** 動画（R2）の公開 URL の先頭。未設定なら空文字 */
export function videoPublicBase(): string {
  return (process.env.NEXT_PUBLIC_R2_PUBLIC_URL ?? '').replace(/\/$/, '')
}
