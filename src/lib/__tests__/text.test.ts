import { cutText, oneLine } from '../text'

describe('cutText', () => {
  it('上限までなら、そのまま', () => {
    expect(cutText('練習🎸', 4)).toBe('練習🎸')
  })

  it('絵文字の途中では切らない', () => {
    expect(cutText('練習🎸', 3)).toBe('練習')
    expect(cutText('🎸🎸🎸', 4)).toBe('🎸🎸')
  })
})

describe('oneLine', () => {
  it('改行とタブは空白にし、前後の空白を落とす', () => {
    expect(oneLine(' スタジオ難波\r\n\n2階\tA ')).toBe('スタジオ難波 2階 A')
    expect(oneLine('スタジオ　難波')).toBe('スタジオ　難波')
  })

  it('文字列でなければ空', () => {
    expect(oneLine(undefined)).toBe('')
  })
})
