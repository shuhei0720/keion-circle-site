import { ValidationError } from '@/lib/errors'
import { parseSongLines } from '../song-lines.logic'
import { withoutKnownSongs } from '../songs.logic'

describe('まとめて貼る', () => {
  it('表から写したもの: 番号の列・見出しの行・曲の無い行をとばし、列の中身で読み分ける', () => {
    const text = [
      'NO.\t曲名\tバンド/アーティスト\tYouTube\t歌詞\t所要時間\t推薦者',
      '1\tロビンソン\tスピッツ\thttps://youtu.be/aaa\thttps://example.com/lyrics\t04:20:00\t推薦した人',
      '2.0\t3月9日\tレミオロメン\t\t\t4：21\t',
      '3\t\t\t\t\t\t',
      '',
      '4\t小さな恋のうた\tMONGOL800\r',
    ].join('\n')
    expect(parseSongLines(text)).toEqual([
      { title: 'ロビンソン', artist: 'スピッツ', youtubeUrl: 'https://youtu.be/aaa', lyricsUrl: 'https://example.com/lyrics', seconds: 260, note: null },
      { title: '3月9日', artist: 'レミオロメン', youtubeUrl: null, lyricsUrl: null, seconds: 261, note: null },
      { title: '小さな恋のうた', artist: 'MONGOL800', youtubeUrl: null, lyricsUrl: null, seconds: null, note: null },
    ])
  })

  const brief = (text: string) => parseSongLines(text).map(({ title, artist, youtubeUrl, lyricsUrl, seconds }) => [title, artist, youtubeUrl, lyricsUrl, seconds])

  it('見出しの行があれば、列の名前で読む。空の列があっても、推薦者や担当の名前を取り違えない', () => {
    const header = 'NO.\t曲名\tバンド/アーティスト\tYouTube\t歌詞\t次回練習\t所要時間\t推薦者\tKey\tボーカル'
    expect(
      brief([header, '1\t曲ア\t\t\thttps://example.com/a\t\t0:04:20\t推薦した人\tC\t歌う人', '\t曲イ\t\t未定\t\t\t\t推薦した人\t\t歌う人', '3\t\t名前だけ\t\t\t\t\t推薦した人\t\t'].join('\n'))
    ).toEqual([
      ['曲ア', null, null, 'https://example.com/a', 260],
      ['曲イ', null, null, null, null],
    ])
    // 列の並びが違っても読める
    expect(brief('歌手\tタイトル\n仮のバンド\t曲ウ')).toEqual([['曲ウ', '仮のバンド', null, null, null]])
  })

  it('見出しの行が無い表は、位置と形で読む。空の列をつめない', () => {
    const rows = ['1\t曲ア\t\t\thttps://www.uta-net.com/a\t04:20\t推薦した人', '\t曲イ\t仮のバンド\thttps://www.youtube.com/watch?v=x', '①\t曲ウ', '4.\t曲エ\t\thttps://drive.google.com/a', '12\t\t名前だけ']
    expect(brief(rows.join('\n'))).toEqual([
      ['曲ア', null, null, 'https://www.uta-net.com/a', 260],
      ['曲イ', '仮のバンド', 'https://www.youtube.com/watch?v=x', null, null],
      ['曲ウ', null, null, null, null],
      ['曲エ', null, 'https://drive.google.com/a', null, null],
    ])
    // 番号の列が無ければ、数字だけの曲名も読める
    expect(brief('39\t初音の人\n曲オ\t仮のバンド\n1999\tPrince').map(([title]) => title)).toEqual(['39', '曲オ', '1999'])
  })

  it('改行の入ったセルを、1つのセルとして読む。URL が2つあれば、はじめの1つを使う', () => {
    const rows = ['NO.\t"曲名\n(正式)"\tアーティスト\tYouTube\t推薦者\tボーカル', '1\t"ロビン\nソン"\tスピッツ\t"https://youtu.be/a\nhttps://youtu.be/b"\t"太郎\n花子"\t歌う人', '2\t"QQ引用符QQの曲"\t\t\t\t']
    expect(brief(rows.join('\r\n').replaceAll('Q', '"'))).toEqual([
      ['ロビン ソン', 'スピッツ', 'https://youtu.be/a', null, null],
      ['"引用符"の曲', null, null, null, null],
    ])
    // 表でないものは、引用符もそのまま読む
    expect(brief('"Heroes" / David Bowie')).toEqual([['"Heroes"', 'David Bowie', null, null, null]])
  })

  it('多すぎる曲・長すぎる行・正しくない内容は、行の番号を付けて断る。読むのに時間がかからない', () => {
    const lines = (count: number) => Array.from({ length: count }, (_, i) => `曲${i}`).join('\n')
    expect(parseSongLines(lines(200))).toHaveLength(200)
    expect(() => parseSongLines(lines(201))).toThrow('一度に足せるのは200曲までです')
    expect(() => parseSongLines(`曲ア\n${' '.repeat(3001)}`)).toThrow('2行目が長すぎます')
    expect(() => parseSongLines(`曲ア\n${'あ'.repeat(101)}`)).toThrow('2行目: 曲名は100文字以内で入力してください')
    const start = performance.now()
    const songs = parseSongLines(Array.from({ length: 200 }, (_, i) => `${'題'.repeat(90)}${i} / ${'歌'.repeat(90)}`).join('\n'))
    expect(withoutKnownSongs(songs, songs)).toEqual([])
    expect(performance.now() - start).toBeLessThan(1000)
  })

  it('スラッシュ区切り: 題名の中の記号では切らない。数字だけの曲名も読める', () => {
    expect(parseSongLines('AC/DCのうた / 仮のバンド / https://youtu.be/x\n1999 / Prince\n曲名だけ').map(({ title, artist, youtubeUrl }) => [title, artist, youtubeUrl])).toEqual([
      ['AC/DCのうた', '仮のバンド', 'https://youtu.be/x'],
      ['1999', 'Prince', null],
      ['曲名だけ', null, null],
    ])
  })

  it('囲みではない引用符（「同上」や、題名の引用符）で、行をまとめない', () => {
    expect(brief('1\t曲A\tスピッツ\n2\t曲B\t"\n3\t曲C\t"\n4\t曲D\t"\n5\t曲E\t"').map(([title]) => title)).toEqual(['曲A', '曲B', '曲C', '曲D', '曲E'])
    expect(brief('"Heroes"\tDavid Bowie\n"Heroes" 2\tDavid Bowie').map(([title]) => title)).toEqual(['"Heroes"', '"Heroes" 2'])
    // 改行で始まるセルと、空のセル
    expect(brief('"\nロビンソン"\t""\t').map(([title, artist]) => [title, artist])).toEqual([['ロビンソン', null]])
  })

  it('「曲」や「タイトル」と書いてあるだけの行を、見出しと取り違えない', () => {
    const rows = ['種別\t曲名\tアーティスト', '曲\tロビンソン\tスピッツ', 'MC\t\t', '曲\tチェリー\t奥田バンド', 'カバー\t楓\tスピッツ', '曲\tタイトル（仮）\t']
    expect(brief(rows.join('\n')).map(([title, artist]) => [title, artist])).toEqual([
      ['ロビンソン', 'スピッツ'],
      ['チェリー', '奥田バンド'],
      ['楓', 'スピッツ'],
      ['タイトル（仮）', null],
    ])
    expect(brief('NO.\t曲名\t推薦者\n1\t曲A\t太郎')).toEqual([['曲A', null, null, null, null]])
    expect(brief('曲名\n曲A\nタイトル').map(([title]) => title)).toEqual(['曲A', 'タイトル'])
    // 表の上に題の行があっても、見出しは見つける
    expect(brief('次のライブの候補\t\t\nNO.\t曲名\t推薦者\n1\t曲A\t太郎').map(([title, artist]) => [title, artist])).toEqual([['次のライブの候補', null], ['曲A', null]])
    // YouTube の URL を、見出しの「YouTube」と取り違えない
    const url = 'https://www.youtube.com/watch?v=a'
    expect(brief(`曲名\tアーティスト\t種別\tYouTube\n曲A\tバンドA\t曲（カバー）\t${url}\n曲B\tバンドB\t曲\t${url}`).map(([title]) => title)).toEqual(['曲A', '曲B'])
    expect(brief(`タイトル（仮） / 曲を書いた人 / ${url}`).map(([title]) => title)).toEqual(['タイトル（仮）'])
    expect(brief('タイトル / アーティスト\n曲A / バンドA').map(([title]) => title)).toEqual(['曲A'])
    // 途中にもう一度ある見出しも、とばす
    expect(brief('曲名\tアーティスト\n曲A\tバンドA\nアーティスト\t曲名\nバンドB\t曲B').map(([title, artist]) => [title, artist])).toEqual([['曲A', 'バンドA'], ['曲B', 'バンドB']])
  })

  it('番号の列に番号でない言葉があっても、曲名を取り違えない', () => {
    expect(brief('1\t曲A\tバンドA\n追加\t曲B\tバンドB').map(([title, artist]) => [title, artist])).toEqual([['曲A', 'バンドA'], ['曲B', 'バンドB']])
    expect(brief('39\t初音の人\t太郎\n紅\t仮のバンド\t花子').map(([title]) => title)).toEqual(['39', '紅'])
    expect(brief('NO.\t候補曲\tアーティスト\n1\t曲A\tバンドA').map(([title]) => title)).toEqual(['曲A'])
  })

  it('文の行に 1 から順に振った番号は、曲名に入れない', () => {
    expect(brief('1. 曲A\n2. 曲B / バンドB\n３．曲C\n4)曲D').map(([title, artist]) => [title, artist])).toEqual([['曲A', null], ['曲B', 'バンドB'], ['曲C', null], ['曲D', null]])
    expect(brief('①曲A\n② 曲B').map(([title]) => title)).toEqual(['曲A', '曲B'])
    // 番号の無い行が混ざっていても、番号が順に並んでいれば外す。番号を外すのは、はじめの1つだけ
    expect(brief('次のライブの候補\n1. 3.11の歌\n\n2. 曲B').map(([title]) => title)).toEqual(['次のライブの候補', '3.11の歌', '曲B'])
  })

  it('数字で始まる曲名を、番号と取り違えない（1行だけ・順に並んでいない・区切りが無い）', () => {
    expect(brief('1. 曲A').map(([title]) => title)).toEqual(['1. 曲A'])
    expect(brief('2.5次元の歌\n1.2.3').map(([title]) => title)).toEqual(['2.5次元の歌', '1.2.3'])
    expect(brief('1. 曲A\n3. 曲C').map(([title]) => title)).toEqual(['1. 曲A', '3. 曲C'])
    expect(brief('1 曲A\n2 曲B\n3月9日').map(([title]) => title)).toEqual(['1 曲A', '2 曲B', '3月9日'])
    // 点のすぐあとが数字の行だけなら、順に並んでいても番号ではない
    expect(brief('1.5倍速の恋\n2.5次元の彼女\n３．５センチ').map(([title]) => title)).toEqual(['1.5倍速の恋', '2.5次元の彼女', '３．５センチ'])
    // 番号のあとに空白を置く書き方の中では、点のすぐあとが数字の行は、曲名
    expect(brief('1. 曲A\n2. 曲B\n3.5センチの恋').map(([title]) => title)).toEqual(['曲A', '曲B', '3.5センチの恋'])
  })

  it('空白を置かずに番号を振った文は、数字で始まる曲名があっても、番号を外す。番号だけの行は、とばす', () => {
    expect(brief('1.曲A\n2.22才の別れ\n3.曲C').map(([title]) => title)).toEqual(['曲A', '22才の別れ', '曲C'])
    expect(brief('1.3月9日\n2.曲B\n3.曲C').map(([title]) => title)).toEqual(['3月9日', '曲B', '曲C'])
    expect(brief('１．曲A\n２．曲B\n３．3月9日').map(([title]) => title)).toEqual(['曲A', '曲B', '3月9日'])
    expect(brief('1. 曲A\n2.\n3. 曲C').map(([title]) => title)).toEqual(['曲A', '曲C'])
    // 1行だけの番号は、そのまま
    expect(brief('1.').map(([title]) => title)).toEqual(['1.'])
    expect(brief('1.5倍速\n2.').map(([title]) => title)).toEqual(['1.5倍速', '2.'])
  })

  it('「①」「1)」で番号を振った文では、点のすぐあとが数字の行は、曲名', () => {
    expect(brief('①曲A\n②曲B\n3.5センチ').map(([title]) => title)).toEqual(['曲A', '曲B', '3.5センチ'])
    expect(brief('1)曲A\n2)曲B\n3.5センチの恋').map(([title]) => title)).toEqual(['曲A', '曲B', '3.5センチの恋'])
    expect(brief('①曲A\n2.5次元の彼女').map(([title]) => title)).toEqual(['①曲A', '2.5次元の彼女'])
  })

  it('番号だけの欄のあとに曲名が続く行は、番号の欄を外して読む。番号を外すと曲名と読めなくなる行は、外さない', () => {
    expect(brief('1. / 曲A / バンドA\n2. / 曲B / バンドB').map(([title, artist]) => [title, artist])).toEqual([['曲A', 'バンドA'], ['曲B', 'バンドB']])
    expect(brief('1.曲A\n2.4:33\n3.曲C').map(([title]) => title)).toEqual(['曲A', '2.4:33', '曲C'])
    expect(brief('1. 4:33\n2. 曲B').map(([title]) => title)).toEqual(['1. 4:33', '曲B'])
  })

  it('長い空白や引用符の並びを貼られても、時間がかからない', () => {
    const started = performance.now()
    for (const text of ['\t"' + ' '.repeat(49_996) + '"', '\t"a' + '\n '.repeat(24_000) + '"', '\n""'.repeat(16_000) + '\t', '\t' + '"'.repeat(49_999), '\n"a'.repeat(16_000) + '\t']) {
      try {
        parseSongLines(text)
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError)
      }
    }
    // 直す前は、1つで3秒かかった
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
