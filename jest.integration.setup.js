// 結合テストは固定データを書き込む。接続先がローカルでなければ、1件も実行せずに止める。
import dotenv from 'dotenv'
import { assertLocalDatabase } from './scripts/lib/assert-local-database.js'

dotenv.config({ path: '.env.local', quiet: true })
assertLocalDatabase(process.env.DATABASE_URL)

// 写真・動画の保存先の URL。設定が無い環境（CI など）でも、手元と同じ条件で流れるようにする（実際に接続はしない）
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://localhost:3901'
process.env.NEXT_PUBLIC_R2_PUBLIC_URL ||= 'http://localhost:3901/r2'
