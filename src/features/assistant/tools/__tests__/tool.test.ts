import { afterPartyInput, assertDateTimes, changedRows, listRow } from '../tool'

const items = (...texts: string[]) => texts.map((text) => ({ text }))
const song = (key: string, text = key) => ({ key, text })

describe('assertDateTimes', () => {
  it('時刻まである日時だけを通す', () => {
    expect(() => assertDateTimes(['2027-01-11T19:00', '2027-01-11T19:00:00'])).not.toThrow()
    // 終わりを一緒に書かれたら断る。前だけを読むと、終わりが黙って消える
    for (const value of ['2027-01-11', '2027-01-11T19:00〜21:00', '2027-01-11T19:00/21:00', null]) expect(() => assertDateTimes([value])).toThrow('2027-01-11T19:00 の形で')
  })
})

describe('afterPartyInput', () => {
  it('省かれたものと null は、言われていないとみなす', () => {
    expect([afterPartyInput({}), afterPartyInput({ after_party: null }), afterPartyInput({ after_party: 'undecided' })]).toEqual([undefined, undefined, 'undecided'])
  })

  it.each(['あり', 'true', true, ''])('知らない値（%s）は、未定にせずに断る', (value) => {
    expect(() => afterPartyInput({ after_party: value })).toThrow('yes・no・undecided')
  })
})

describe('changedRows', () => {
  it('変わる項目だけを「前 → 後」で並べる。空は（なし）', () => {
    const rows = [{ label: '題名', before: '練習', after: '練習' }, { label: '場所', before: '', after: 'スタジオ梅田' }]
    expect(changedRows(rows)).toEqual([{ label: '場所', value: '（なし） → スタジオ梅田' }])
  })

  it('何行もある文章は、前と後を分ける', () => {
    expect(changedRows([{ label: '自己紹介', before: 'ボーカルです。', after: 'ボーカルです。\nギター練習中' }])).toEqual([
      { label: '前の自己紹介', value: 'ボーカルです。' },
      { label: '新しい自己紹介', value: 'ボーカルです。\nギター練習中' },
    ])
  })
})

describe('listRow', () => {
  it('変わらなければ、行を出さない', () => {
    expect(listRow('候補', items('1日', '2日'), items('1日', '2日'))).toEqual([])
    expect(listRow('候補', [], [])).toEqual([])
  })

  it('足すものと外すものだけを書く。残るものは書かない', () => {
    expect(listRow('候補', items('1日', '2日'), items('2日', '3日'))).toEqual([{ label: '候補', value: '外す: 1日\n足す: 3日' }])
    expect(listRow('候補', [], items('1日'))).toEqual([{ label: '候補', value: '足す: 1日' }])
    expect(listRow('候補', items('1日'), [])).toEqual([{ label: '候補', value: '外す: 1日' }])
  })

  it('同じ題名で中身だけ変わったものは、前と後を書く', () => {
    expect(listRow('課題曲', [song('曲A', '曲A（ドラム: 田中）'), song('曲B')], [song('曲A', '曲A（ドラム: 鈴木）'), song('曲B')], true)).toEqual([
      { label: '課題曲', value: '変える: 曲A（ドラム: 田中） → 曲A（ドラム: 鈴木）' },
    ])
  })

  it('URL の付いた曲のように何行もあるものは、前と後を分ける', () => {
    expect(listRow('課題曲', [song('曲A', '曲A（ドラム: 田中）\n動画 https://youtu.be/a')], [song('曲A', '曲A（ドラム: 鈴木）\n動画 https://youtu.be/a')], true)).toEqual([
      { label: '課題曲', value: '変える前: 曲A（ドラム: 田中）\n動画 https://youtu.be/a\n変えた後: 曲A（ドラム: 鈴木）\n動画 https://youtu.be/a' },
    ])
  })

  it('並び順に意味があるときだけ、並べ替えを書く', () => {
    const [before, after] = [[song('曲A', '曲A（動画）'), song('曲B')], [song('曲B'), song('曲A', '曲A（動画）')]]
    expect(listRow('課題曲', before, after, true)).toEqual([{ label: '課題曲', value: '並び: 曲B、曲A' }])
    expect(listRow('参加者', before, after)).toEqual([])
    // 最後に足しただけなら、並びは書かない。途中に入れたら書く
    expect(listRow('課題曲', before, [...before, song('曲C')], true)).toEqual([{ label: '課題曲', value: '足す: 曲C' }])
    expect(listRow('課題曲', before, [song('曲C'), ...before], true)).toEqual([{ label: '課題曲', value: '足す: 曲C\n並び: 曲C、曲A、曲B' }])
  })

  it('同じ名前が2つあって見分けられないときは、前と後の全部を並べる', () => {
    expect(listRow('課題曲', [song('曲A', '曲A（1回目）'), song('曲A', '曲A（2回目）')], [song('曲A', '曲A（1回目）')], true)).toEqual([
      { label: '前の課題曲', value: '曲A（1回目）\n曲A（2回目）' },
      { label: '新しい課題曲', value: '曲A（1回目）' },
    ])
  })
})
