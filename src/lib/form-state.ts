// フォームと Server Action の間でやり取りする結果の型（画面側・サーバー側の両方から使う）。

/** フォームへ返す結果。error があれば画面に表示する。saved は「保存できた」ことを画面に出したいときに使う */
export type FormState = { error: string | null; saved?: boolean }

export const EMPTY_FORM_STATE: FormState = { error: null }
