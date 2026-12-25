/**
 * AI の機能が使えるか。鍵（Claude の API キー）が設定されていなければ、サイトのほかの部分には影響させずに、この機能だけを隠す。
 * すべてのページから呼ばれるので、ここで API のライブラリを読み込まない（接続は src/features/assistant/assistant.model.ts）。
 */
export function isAiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY)
}
