// 動画の書き出しを、小分け送信（マルチパートアップロード）の「パート」に切り分ける。
//
// 変換ライブラリは、ほぼ先頭から順に書き出すが、最後に先頭付近へ戻って書き足す
// （再生に必要な目次を先頭に置くため）。そこで、先頭の数パートだけは最後まで手元に置き、
// それ以降のパートは埋まった順に送り出す。使うメモリは動画の長さに関係なく一定になる。

/** 1パートの大きさ。R2 は「最後以外すべて同じ大きさ・5MiB 以上」を要求する */
export const PART_SIZE = 8 * 1024 * 1024

/** 最後まで手元に置く先頭パートの数（32MiB ぶん。数時間の動画の目次が収まる） */
export const HELD_PARTS = 4

export type AssembledPart = {
  /** 1 から始まるパート番号 */
  partNumber: number
  bytes: Uint8Array<ArrayBuffer>
}

/** すでに送り出したパートへの書き込みが来た（想定外の書き出し順） */
export class LateWriteError extends Error {
  constructor(position: number) {
    super(`送信済みの位置（${position}）への書き込みがありました`)
    this.name = 'LateWriteError'
  }
}

export class PartAssembler {
  private readonly buffers = new Map<number, Uint8Array<ArrayBuffer>>()
  private readonly flushed = new Set<number>()
  private end = 0

  constructor(
    private readonly partSize: number = PART_SIZE,
    private readonly heldParts: number = HELD_PARTS
  ) {}

  /** これまでに書き込まれた範囲の終わり（＝ファイルの大きさ） */
  get size(): number {
    return this.end
  }

  /** いま手元に持っているパートの数（メモリ使用量の目安） */
  get bufferedParts(): number {
    return this.buffers.size
  }

  /**
   * 書き出されたデータを受け取る。送ってよくなったパートがあれば返す。
   * 書き込みの先頭が次のパートのさらに先まで進んだパートを「埋まった」とみなす。
   */
  write(data: Uint8Array, position: number): AssembledPart[] {
    let offset = 0
    while (offset < data.length) {
      const absolute = position + offset
      const index = Math.floor(absolute / this.partSize)
      if (this.flushed.has(index)) throw new LateWriteError(absolute)
      let buffer = this.buffers.get(index)
      if (!buffer) {
        buffer = new Uint8Array(this.partSize)
        this.buffers.set(index, buffer)
      }
      const inPart = absolute - index * this.partSize
      const length = Math.min(data.length - offset, this.partSize - inPart)
      buffer.set(data.subarray(offset, offset + length), inPart)
      offset += length
    }
    this.end = Math.max(this.end, position + data.length)

    const ready: AssembledPart[] = []
    for (const index of [...this.buffers.keys()].sort((a, b) => a - b)) {
      // 1パートぶんの余裕を見てから送り出す（わずかな書き戻しに耐えるため）
      if (index >= this.heldParts && this.end >= (index + 2) * this.partSize) {
        ready.push(this.take(index, this.partSize))
      }
    }
    return ready
  }

  /** 書き出しが終わったら呼ぶ。手元に残っているパートを、番号順にすべて返す */
  finish(): AssembledPart[] {
    if (this.end === 0) throw new Error('書き出されたデータがありません')
    const lastIndex = Math.floor((this.end - 1) / this.partSize)
    const parts: AssembledPart[] = []
    for (let index = 0; index <= lastIndex; index++) {
      if (this.flushed.has(index)) continue
      // 一度も書かれなかった範囲は 0 で埋まったパートとして送る（ファイルの位置をずらさないため）
      if (!this.buffers.has(index)) this.buffers.set(index, new Uint8Array(this.partSize))
      const length = index === lastIndex ? this.end - lastIndex * this.partSize : this.partSize
      parts.push(this.take(index, length))
    }
    return parts
  }

  private take(index: number, length: number): AssembledPart {
    const buffer = this.buffers.get(index)!
    this.buffers.delete(index)
    this.flushed.add(index)
    return { partNumber: index + 1, bytes: length === buffer.length ? buffer : buffer.slice(0, length) }
  }
}
