import { LateWriteError, PartAssembler } from '../part-assembler'

// テストでは 1パート = 10 バイト、先頭 2 パートを手元に置く設定にする
const PART = 10
const HELD = 2

const bytes = (length: number, start = 0) => Uint8Array.from({ length }, (_, i) => (start + i) % 251)

/** パートを番号順に並べてつなげる */
function join(parts: { partNumber: number; bytes: Uint8Array }[]): Uint8Array {
  const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber)
  const out = new Uint8Array(sorted.reduce((sum, p) => sum + p.bytes.length, 0))
  let offset = 0
  for (const part of sorted) {
    out.set(part.bytes, offset)
    offset += part.bytes.length
  }
  return out
}

describe('PartAssembler', () => {
  it('順に書いたデータが、パートをつなげると元どおりになる', () => {
    const assembler = new PartAssembler(PART, HELD)
    const source = bytes(73)
    const parts = []
    for (let pos = 0; pos < source.length; pos += 7) {
      parts.push(...assembler.write(source.subarray(pos, pos + 7), pos))
    }
    parts.push(...assembler.finish())

    expect(join(parts)).toEqual(source)
    expect(assembler.size).toBe(73)
  })

  it('最後以外のパートはすべて同じ大きさになる（R2 の条件）', () => {
    const assembler = new PartAssembler(PART, HELD)
    const parts = [...assembler.write(bytes(73), 0), ...assembler.finish()].sort((a, b) => a.partNumber - b.partNumber)

    expect(parts.map((p) => p.partNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(parts.slice(0, -1).every((p) => p.bytes.length === PART)).toBe(true)
    expect(parts.at(-1)!.bytes.length).toBe(3)
  })

  it('ちょうどパートの倍数の大きさなら、最後のパートも同じ大きさ', () => {
    const assembler = new PartAssembler(PART, HELD)
    const parts = [...assembler.write(bytes(40), 0), ...assembler.finish()]

    expect(parts).toHaveLength(4)
    expect(parts.every((p) => p.bytes.length === PART)).toBe(true)
  })

  it('先頭のパートは最後まで送り出さない。それ以降は、書き込みが先へ進んだら送り出す', () => {
    const assembler = new PartAssembler(PART, HELD)

    // 49 バイト目まで書いた時点では、3番目のパート（20〜29）だけが送り出せる
    expect(assembler.write(bytes(49), 0).map((p) => p.partNumber)).toEqual([3])
    // さらに進むと 4番目も送り出せる
    expect(assembler.write(bytes(11, 49), 49).map((p) => p.partNumber)).toEqual([4, 5])
    // 先頭の2つと末尾は finish で出てくる
    expect(assembler.finish().map((p) => p.partNumber)).toEqual([1, 2, 6])
  })

  it('最後に先頭へ戻って書き足しても、正しく反映される（目次を先頭に書く動き）', () => {
    const assembler = new PartAssembler(PART, HELD)
    const source = bytes(95)
    const parts = []
    // 先頭 15 バイトを空けたまま、本体を順に書く
    parts.push(...assembler.write(source.subarray(15), 15))
    // 最後に、空けておいた先頭を書く
    parts.push(...assembler.write(source.subarray(0, 15), 0))
    parts.push(...assembler.finish())

    expect(join(parts)).toEqual(source)
  })

  it('1回の書き込みが複数のパートにまたがっても正しく分かれる', () => {
    const assembler = new PartAssembler(PART, HELD)
    const source = bytes(35, 100)
    const parts = [...assembler.write(source, 0), ...assembler.finish()]

    expect(join(parts)).toEqual(source)
  })

  it('手元に持つパートの数は、動画の長さに関係なく一定に収まる', () => {
    const assembler = new PartAssembler(PART, HELD)
    let max = 0
    for (let pos = 0; pos < 10_000; pos += 3) {
      assembler.write(bytes(3, pos), pos)
      max = Math.max(max, assembler.bufferedParts)
    }

    expect(max).toBeLessThanOrEqual(HELD + 2)
  })

  it('送り出したあとのパートへ書き込まれたら、黙って壊さずに例外で止める', () => {
    const assembler = new PartAssembler(PART, HELD)
    assembler.write(bytes(60), 0) // 3〜4番目のパートは送り出し済み

    expect(() => assembler.write(bytes(2), 25)).toThrow(LateWriteError)
  })

  it('書き込まれなかった範囲は 0 で埋める（位置をずらさない）', () => {
    const assembler = new PartAssembler(PART, HELD)
    assembler.write(Uint8Array.of(9, 9), 12)
    const out = join(assembler.finish())

    expect(out).toHaveLength(14)
    expect([...out.subarray(0, 12)].every((b) => b === 0)).toBe(true)
    expect([...out.subarray(12)]).toEqual([9, 9])
  })

  it('何も書かれないまま finish すると例外', () => {
    expect(() => new PartAssembler(PART, HELD).finish()).toThrow('書き出されたデータがありません')
  })

  it('返したパートは、あとの書き込みで書き換わらない', () => {
    const assembler = new PartAssembler(PART, HELD)
    const [third] = assembler.write(bytes(49), 0)
    const snapshot = [...third.bytes]
    assembler.write(bytes(40, 7), 49)

    expect([...third.bytes]).toEqual(snapshot)
  })
})
