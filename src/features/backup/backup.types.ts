/** auto は定時実行、manual は「いますぐ保存」 */
export type BackupKind = 'auto' | 'manual'

/** 保存済みのバックアップ1つ */
export type BackupEntry = {
  key: string
  kind: BackupKind
  /** 保存した日時（本来の時刻） */
  takenAt: Date
  size: number
}

/** 1つのテーブルの中身。rows は JSON の配列の文字列（数字の丸めを避けるため、読み込まずにそのまま書き出す） */
export type TableDump = { name: string; columns: string[]; count: number; rows: string }
