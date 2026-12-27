import { barBeat, barHeight } from '../wave.logic'

const INDEXES = Array.from({ length: 62 }, (_, index) => index)

/** その時刻の高さ（こまの間は直線でつなぐ） */
function levelAt(index: number, time: number): number {
  const { steps, duration, start } = barBeat(index)
  const at = (time / duration + start) % 1
  const next = steps.findIndex((step) => step.at > at)
  const [from, to] = [steps[next - 1], steps[next]]
  return from.level + ((to.level - from.level) * (at - from.at)) / (to.at - from.at)
}

function correlation(a: number[], b: number[]): number {
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const [meanA, meanB] = [mean(a), mean(b)]
  const sum = (pick: (index: number) => number) => a.reduce((total, _, index) => total + pick(index), 0)
  return sum((i) => (a[i] - meanA) * (b[i] - meanB)) / Math.sqrt(sum((i) => (a[i] - meanA) ** 2) * sum((i) => (b[i] - meanB) ** 2))
}

describe('barHeight', () => {
  test('どの棒も、帯に収まり、点に見えない高さになる', () => {
    for (const index of INDEXES) {
      expect(barHeight(index)).toBeGreaterThanOrEqual(0.35)
      expect(barHeight(index)).toBeLessThanOrEqual(1)
    }
  })
})

describe('barBeat', () => {
  test('一巡の始まりと終わりが同じ高さで、時刻の順に、上がると下がるをくり返す', () => {
    for (const index of INDEXES) {
      const { steps, duration, start } = barBeat(index)
      expect([steps[0].at, steps.at(-1)!.at]).toEqual([0, 1])
      expect(steps.at(-1)!.level).toBe(steps[0].level)
      const moves = steps.slice(1).map((step, i) => step.level - steps[i].level)
      steps.slice(1).forEach((step, i) => expect(step.at).toBeGreaterThan(steps[i].at))
      moves.slice(1).forEach((move, i) => expect(move * moves[i]).toBeLessThan(0))
      for (const { level } of steps) {
        expect(level).toBeGreaterThanOrEqual(0.15)
        expect(level).toBeLessThanOrEqual(1)
      }
      expect(duration).toBeGreaterThanOrEqual(1500)
      expect(duration).toBeLessThanOrEqual(2400)
      expect(start).toBeGreaterThanOrEqual(0)
      expect(start).toBeLessThan(1)
    }
  })

  test('同じ番号なら、いつも同じ動きになる', () => {
    expect(barBeat(7)).toEqual(barBeat(7))
  })

  test('隣の棒が、少し遅れて同じ動きをしない（横へ流れて見えない）', () => {
    const times = Array.from({ length: 600 }, (_, n) => 5000 + n * 30)
    for (let lag = -600; lag <= 600; lag += 60) {
      const similar = INDEXES.slice(0, -1).map((index) =>
        correlation(times.map((time) => levelAt(index, time)), times.map((time) => levelAt(index + 1, time + lag)))
      )
      const average = similar.reduce((sum, value) => sum + value, 0) / similar.length
      expect(Math.abs(average)).toBeLessThan(0.25)
    }
  })
})
