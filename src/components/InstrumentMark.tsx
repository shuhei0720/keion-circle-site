import { hasInstrumentMark, instrumentEmoji, instrumentMark } from '@/lib/instruments'
import { INSTRUMENT_ICONS } from './instrument-icons'
import { Mark } from './Mark'

/** 専用の絵文字が無い楽器の絵。ある楽器なら null */
function iconOf(name: string) {
  const icon = INSTRUMENT_ICONS.get(name)
  return icon ? (
    <svg className="instrument-icon" viewBox="0 0 64 64" aria-hidden="true">
      {icon}
    </svg>
  ) : null
}

/**
 * 楽器の名前の代わりに、画面へ出す印。絵を入れられない所（貼る文・選択肢・AI）では instrumentMark を使う。
 * 「その他」に書いた名前は、途中で折り返せるようにする（20文字まであり、折り返さないと、表や枠を押し広げる）
 */
export function InstrumentMark({ name }: { name: string }) {
  return <Mark emoji={iconOf(name) ?? instrumentMark(name)} label={name} wrap={!hasInstrumentMark(name)} />
}

/** 楽器を選ぶ欄に出す、印と名前。印は名前と重なるので、読み上げない */
export function InstrumentChoice({ name }: { name: string }) {
  return (
    <span>
      <span aria-hidden="true">{iconOf(name) ?? instrumentEmoji(name)}</span>&nbsp;{name}
    </span>
  )
}
