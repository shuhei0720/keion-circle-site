import { InstrumentMark } from '@/components/InstrumentMark'
import { instrumentName } from '../schedule.logic'
import type { Song } from '../schedule.types'

/** 担当1人分（印と名前）。印だけが行の終わりに残らないように、印と空白を分けない */
export function PartLabel({ instrument, player }: Song['parts'][number]) {
  return (
    <>
      <span className="nowrap">
        <InstrumentMark name={instrumentName(instrument)} />
        &nbsp;
      </span>
      {player}
    </>
  )
}
