// 結合テストは固定データを書き込む。接続先がローカルでなければ、1件も実行せずに止める。
import dotenv from 'dotenv'
import { assertLocalDatabase } from './scripts/lib/assert-local-database.js'

dotenv.config({ path: '.env.local', quiet: true })
assertLocalDatabase(process.env.DATABASE_URL)
