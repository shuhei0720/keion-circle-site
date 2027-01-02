// service が投げる、利用者に見せてよいエラー。message はそのまま画面に出す。

export class AppError extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}

/** 入力が正しくない */
export class ValidationError extends AppError {}

/** YouTube の上限（1日の上限か、短い時間に使いすぎたとき）で断られた。待てば、また使える */
export class YouTubeLimitError extends ValidationError {}

/** 編集画面を開いたあとに更新されていた。重ねて保存すると、ほかの人の変更が消える。返事が届かずに、同じ人がもう一度押したときも来る */
export class UpdatedSinceOpenedError extends ValidationError {
  constructor(what: string) {
    super(`編集画面を開いたあとに、この${what}が更新されました（ほかの人の編集か、前に押した分）。今回の分は保存していません。入力した内容を控えてから、ページを読み込み直してください。`)
  }
}

/**
 * 画面を開いたあとに、ほかの画面で変わっていた。画面を新しくすれば理由が見えるので、actionError が新しくする。
 * 使ってよい場合は docs/rules/architecture.md の「入力フォームとボタン」。編集画面の保存には使わない（UpdatedSinceOpenedError を使う）
 */
export class OutdatedScreenError extends ValidationError {}

/** まだ準備ができていない。少し待ってやり直せば通る（上げた直後の動画が、YouTube に出そろっていないとき） */
export class NotReadyError extends AppError {}

/** その操作をする権限がない */
export class ForbiddenError extends AppError {
  constructor(message = 'この操作をする権限がありません') {
    super(message)
  }
}

/** 対象が見つからない */
export class NotFoundError extends AppError {
  constructor(message = '見つかりませんでした') {
    super(message)
  }
}
