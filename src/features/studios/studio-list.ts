// 探せるスタジオの一覧。2026年12月に、それぞれの予約サイトから写した。店が増えたり電話が変わったりしたら、ここを直す。
import type { Studio } from './studios.types'

/**
 * - `studiol`: https://studi-ol.com の大阪・兵庫の店。ピアノ・ダンス専用の店は入れない
 * - `246`: https://www.studio246.net の全店
 *
 * `skipRooms` は、バンドで使えない部屋（個人練習・レッスン用）の番号。`minutes` は駅からの徒歩（分）で、書いていない店は null。
 * `tel` が携帯電話の店は、個人の番号かもしれないので null にする（予約ページで分かる）
 */
export const STUDIOS: Studio[] = [
  { id: 'studiol-673', site: 'studiol', no: '673', name: 'ベースオントップ アメ村店', tel: '06-6214-5341', near: [{ station: '四ツ橋', minutes: 2 }, { station: '心斎橋', minutes: 6 }], skipRooms: [4037] },
  { id: 'studiol-682', site: 'studiol', no: '682', name: 'ベースオントップ 心斎橋店', tel: '06-6120-1434', near: [{ station: '心斎橋', minutes: 1 }] },
  { id: 'studiol-672', site: 'studiol', no: '672', name: 'ベースオントップ 東心斎橋店', tel: '06-6282-5775', near: [{ station: '心斎橋', minutes: 2 }, { station: '長堀橋', minutes: 5 }] },
  { id: 'studiol-674', site: 'studiol', no: '674', name: 'ベースオントップ なんば店', tel: '06-6646-0191', near: [{ station: 'なんば', minutes: 3 }] },
  { id: 'studiol-671', site: 'studiol', no: '671', name: 'ベースオントップ 梅田店', tel: '06-6360-6126', near: [{ station: '梅田', minutes: null }, { station: '大阪', minutes: null }, { station: '中崎町', minutes: 8 }] },
  { id: 'studiol-675', site: 'studiol', no: '675', name: 'ベースオントップ 天王寺店', tel: '06-6774-0690', near: [{ station: '天王寺', minutes: 3 }] },
  { id: 'studiol-654', site: 'studiol', no: '654', name: 'ベースオントップ 京橋店', tel: '06-6939-6262', near: [{ station: '京橋', minutes: null }] },
  { id: 'studiol-676', site: 'studiol', no: '676', name: 'ベースオントップ 深井駅前店', tel: '072-277-0116', near: [{ station: '深井', minutes: 3 }] },
  { id: 'studiol-679', site: 'studiol', no: '679', name: 'ベースオントップ 甲東園店', tel: '0798-54-3885', near: [{ station: '甲東園', minutes: 1 }] },
  { id: 'studiol-680', site: 'studiol', no: '680', name: 'ベースオントップ 三宮店', tel: '078-393-5393', near: [{ station: '三宮', minutes: 5 }] },
  { id: 'studiol-678', site: 'studiol', no: '678', name: 'ベースオントップ 尼崎店', tel: '06-6414-1227', near: [{ station: '尼崎', minutes: 3 }], skipRooms: [2904] },
  { id: 'studiol-546', site: 'studiol', no: '546', name: 'グリーンスタジオ', tel: '06-6211-1337', near: [{ station: '心斎橋', minutes: 6 }, { station: '四ツ橋', minutes: 6 }, { station: 'なんば', minutes: 8 }] },
  { id: 'studiol-584', site: 'studiol', no: '584', name: 'music studio Magic', tel: '072-320-3792', near: [{ station: 'なかもず', minutes: 4 }], skipRooms: [2342] },
  { id: 'studiol-617', site: 'studiol', no: '617', name: 'スタジオテンダー', tel: '06-6322-5532', near: [{ station: '上新庄', minutes: 8 }, { station: '下新庄', minutes: 19 }] },
  { id: 'studiol-618', site: 'studiol', no: '618', name: '四ツ橋LMスタジオ', tel: '06-6531-0025', near: [{ station: '四ツ橋', minutes: 1 }, { station: '心斎橋', minutes: 5 }] },
  { id: 'studiol-694', site: 'studiol', no: '694', name: 'STUDIO GROOVIN’', tel: '06-6105-9975', near: [{ station: '江坂', minutes: 5 }] },
  { id: 'studiol-711', site: 'studiol', no: '711', name: 'Hit Studio Nakatsu', tel: '06-6920-2112', near: [{ station: '中津', minutes: 1 }] },
  { id: 'studiol-733', site: 'studiol', no: '733', name: 'Studio MAX アメ村', tel: '06-6212-4566', near: [{ station: '心斎橋', minutes: 5 }] },
  { id: 'studiol-743', site: 'studiol', no: '743', name: 'YANTA STUDIO', tel: null, near: [{ station: '天王寺', minutes: 2 }] },
  { id: 'studiol-756', site: 'studiol', no: '756', name: 'dix studio 24 東大阪店', tel: null, near: [{ station: '河内小阪', minutes: 3 }], skipRooms: [4503] },
  { id: 'studiol-758', site: 'studiol', no: '758', name: 'Hit Studio Taniyon', tel: '06-6920-2112', near: [{ station: '谷町四丁目', minutes: 3 }] },
  { id: 'studiol-761', site: 'studiol', no: '761', name: 'Fireloop Studio Japan', tel: '06-6796-7701', near: [{ station: '寺田町', minutes: 1 }] },
  { id: 'studiol-781', site: 'studiol', no: '781', name: '7th Note', tel: '06-4798-2006', near: [{ station: '中津', minutes: null }] },
  { id: 'studiol-787', site: 'studiol', no: '787', name: 'STUDIO YOU', tel: '06-6383-8565', near: [{ station: '吹田', minutes: null }] },
  { id: 'studiol-848', site: 'studiol', no: '848', name: 'sound cage / Music Studio METEORA', tel: '06-6450-5689', near: [{ station: '天満', minutes: 2 }] },
  { id: 'studiol-863', site: 'studiol', no: '863', name: '瀬楽ドラムガレージ', tel: '06-6978-8410', near: [{ station: '津守', minutes: 7 }] },
  { id: 'studiol-2243', site: 'studiol', no: '2243', name: 'スタジオパズル', tel: '06-4708-6500', near: [{ station: '心斎橋', minutes: 5 }, { station: '四ツ橋', minutes: 5 }] },
  { id: 'studiol-2253', site: 'studiol', no: '2253', name: 'Music Studio N’s', tel: '072-832-7431', near: [{ station: '香里園', minutes: 3 }] },
  { id: 'studiol-2273', site: 'studiol', no: '2273', name: 'Cross Phase Studio', tel: '06-6809-5415', near: [{ station: '天満橋', minutes: 5 }, { station: '大阪天満宮', minutes: 5 }] },
  { id: 'studiol-2288', site: 'studiol', no: '2288', name: 'OTO STUDIO', tel: null, near: [{ station: '芦原橋', minutes: 4 }, { station: '今宮', minutes: 8 }, { station: 'なんば', minutes: 20 }] },
  { id: 'studiol-2369', site: 'studiol', no: '2369', name: 'Studio 9 Space', tel: '06-4708-8470', near: [{ station: '堺筋本町', minutes: 2 }] },
  { id: 'studiol-2372', site: 'studiol', no: '2372', name: 'TAKO STUDIO 江坂店', tel: null, near: [{ station: '江坂', minutes: 1 }] },
  { id: 'studiol-2376', site: 'studiol', no: '2376', name: 'STUDIO NOIZ GARAGE 東大阪店', tel: null, near: [{ station: '長瀬', minutes: 5 }], skipRooms: [4490] },
  { id: 'studiol-2384', site: 'studiol', no: '2384', name: 'Studio Crescone 天王寺店', tel: null, near: [{ station: '天王寺', minutes: 8 }] },
  { id: 'studiol-2397', site: 'studiol', no: '2397', name: 'music studio CAT WALK', tel: '06-6886-3231', near: [{ station: '新大阪', minutes: 3 }] },
  { id: '246-11', site: '246', no: '11', name: 'スタジオ246 JUSO', tel: '06-6305-0246', near: [{ station: '十三', minutes: null }] },
  { id: '246-09', site: '246', no: '09', name: 'スタジオ246 NAMBA', tel: '06-6211-2467', near: [{ station: 'なんば', minutes: null }] },
  { id: '246-08', site: '246', no: '08', name: 'スタジオ246 OSAKA', tel: '06-6361-0246', near: [{ station: '梅田', minutes: null }, { station: '大阪', minutes: null }] },
  { id: '246-10', site: '246', no: '10', name: 'スタジオ246 GEN', tel: '06-6354-1069', near: [{ station: '天神橋筋六丁目', minutes: null }] },
  { id: '246-05', site: '246', no: '05', name: 'スタジオ246 WEST', tel: '078-321-2460', near: [{ station: '三宮', minutes: null }] },
  { id: '246-06', site: '246', no: '06', name: 'スタジオ246 KYOTO', tel: '075-821-2468', near: [{ station: '大宮', minutes: null }] },
  { id: '246-07', site: '246', no: '07', name: 'スタジオ246 NAGOYA', tel: '052-783-2460', near: [{ station: '東山公園', minutes: null }] },
]
