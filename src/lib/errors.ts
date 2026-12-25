// service が投げる、利用者に見せてよいエラー。message はそのまま画面に出す。

export class AppError extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}

/** 入力が正しくない */
export class ValidationError extends AppError {}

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
