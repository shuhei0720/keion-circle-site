import { InstrumentMark } from '@/components/InstrumentMark'

/** 楽器を、印で並べる */
export function InstrumentMarks({ names }: { names: string[] }) {
  if (names.length === 0) return <span className="meta">未登録</span>
  return (
    <span className="instrument-marks">
      {names.map((name) => (
        <InstrumentMark key={name} name={name} />
      ))}
    </span>
  )
}
