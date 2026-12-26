/**
 * Vercel の確認用のサイト（プレビュー）か。
 * 本番と同じデータベースや保存先を見ていることがあるので、毎日の処理は確認用のサイトでは動かさない。手元では false
 */
export const isPreviewSite = (): boolean => Boolean(process.env.VERCEL_ENV) && process.env.VERCEL_ENV !== 'production'
