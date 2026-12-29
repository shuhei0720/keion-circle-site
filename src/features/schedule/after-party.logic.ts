// 懇親会のありなし（予定と日程調整で使う）。null は、まだ決まっていない。

/** 画面と案内文での言い方。決まっていなければ空 */
export const afterPartyLabel = (value: boolean | null): string => (value === null ? '' : value ? 'あり' : 'なし')

/** 決まっていないことも書くときの言い方（AI の答えと確認の枠） */
export const afterPartyState = (value: boolean | null): string => afterPartyLabel(value) || '未定'

/** フォーム（yes / no）と AI（true / false）の値を読む。それ以外は、決まっていないとみなす */
export function parseAfterParty(value: unknown): boolean | null {
  if (value === true || value === 'yes') return true
  return value === false || value === 'no' ? false : null
}
