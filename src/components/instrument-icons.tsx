// 専用の絵文字が無い楽器の絵（このサイト用に描いたもの）。viewBox は 64x64。
// 別のファイルにして <img> で読むと、届かなかったときに楽器が分からなくなる。iPhone は、小さい絵の代わりの文字を出さない
import type { ReactNode } from 'react'

export const INSTRUMENT_ICONS: ReadonlyMap<string, ReactNode> = new Map(
  Object.entries({
    アコースティックギター: (
      <g transform="translate(33 31) rotate(45) scale(0.86)">
        <path d="M0-6C9-7 14-2 13 5 12.5 10 11.5 12 14.5 16.5 21 26 16 40.5 0 40.5-16 40.5-21 26-14.5 16.5-11.5 12-12.5 10-13 5-14-2-9-7 0-6Z" fill="#e6a04a" stroke="#8a4a17" strokeWidth="2" />
        <path d="M0-3C-8-4-11 0-10 5-9.5 11-9 13-12 18-16 26-12 36-2 37.5-9 33-9 24-6 17-4 10-6 3 0-3Z" fill="#f6c57c" />
        <circle cy="11" r="6.2" fill="#3a1f10" stroke="#fbe2b0" strokeWidth="1.6" />
        <rect x="-7.5" y="27" width="15" height="4.6" rx="1.5" fill="#4a2611" />
        <rect x="-3" y="-32" width="6" height="38" fill="#6b3b1c" />
        <rect x="-4.6" y="-43" width="9.2" height="12.5" rx="1.8" fill="#4a2611" />
        <circle cx="-6" cy="-40" r="1.9" fill="#9aa0b0" />
        <circle cx="6" cy="-40" r="1.9" fill="#9aa0b0" />
        <circle cx="-6" cy="-36.5" r="1.9" fill="#9aa0b0" />
        <circle cx="6" cy="-36.5" r="1.9" fill="#9aa0b0" />
        <circle cx="-6" cy="-33" r="1.9" fill="#9aa0b0" />
        <circle cx="6" cy="-33" r="1.9" fill="#9aa0b0" />
        <path d="M-1.3 -31V28" stroke="#fff3d6" strokeWidth="0.7" />
        <path d="M1.3 -31V28" stroke="#fff3d6" strokeWidth="0.7" />
      </g>
    ),
    ウクレレ: (
      <g transform="translate(33 31) rotate(45) scale(0.86)">
        <path d="M0-6C9-7 14-2 13 5 12.5 10 11.5 12 14.5 16.5 21 26 16 40.5 0 40.5-16 40.5-21 26-14.5 16.5-11.5 12-12.5 10-13 5-14-2-9-7 0-6Z" transform="translate(0 -3) scale(1.120 1.020)" fill="#ffd23f" stroke="#b07a00" strokeWidth="2" />
        <circle cy="9" r="5.6" fill="#5a3300" stroke="#fff" strokeWidth="1.8" />
        <rect x="-7" y="25" width="14" height="4.4" rx="1.5" fill="#7a4a10" />
        <rect x="-3.4" y="-20" width="6.8" height="24" fill="#8a5420" />
        <rect x="-6" y="-33" width="12" height="13.5" rx="2.5" fill="#7a4a10" />
        <circle cx="-7.5" cy="-30" r="1.9" fill="#fff" />
        <circle cx="7.5" cy="-30" r="1.9" fill="#fff" />
        <circle cx="-7.5" cy="-24" r="1.9" fill="#fff" />
        <circle cx="7.5" cy="-24" r="1.9" fill="#fff" />
      </g>
    ),
    カホン: (
      <>
        <path d="M12 16 20 7H55L47 16Z" fill="#f3c98b" />
        <path d="M47 16 55 7V49L47 60Z" fill="#a8662a" />
        <rect x="11" y="16" width="36" height="44" rx="2" fill="#dc9a4c" />
        <path d="M12 27H46M12 38H46M12 49H46" stroke="#c07f35" strokeWidth="1.4" />
        <circle cx="29" cy="36" r="9" fill="#3a1f10" stroke="#8a4a17" strokeWidth="2" />
      </>
    ),
    コーラス: (
      <>
        <g stroke="#fff" strokeWidth="13" strokeLinecap="round">
          <path d="M33 56 20 26M31 56 44 26" />
        </g>
        <g transform="translate(23 34) rotate(-24)">
          <path d="M-5-8H5L3 25a3 3 0 0 1-6 0Z" fill="#3b3b45" />
          <path d="M-5-8H0V28a3 3 0 0 1-3-3Z" fill="#5a5a66" />
          <rect x="-7" y="-12" width="14" height="5" rx="2" fill="#f2b632" />
          <circle cy="-19" r="10" fill="#a9adba" />
          <path d="M-8.6-24H8.6M-10-19H10M-8.6-14H8.6M-4.5-28V-10M0-29V-9M4.5-28V-10" stroke="#fff" strokeOpacity=".55" strokeWidth="1.1" />
        </g>
        <g transform="translate(41 34) rotate(24)">
          <path d="M-5-8H5L3 25a3 3 0 0 1-6 0Z" fill="#3b3b45" />
          <path d="M-5-8H0V28a3 3 0 0 1-3-3Z" fill="#5a5a66" />
          <rect x="-7" y="-12" width="14" height="5" rx="2" fill="#f2b632" />
          <circle cy="-19" r="10" fill="#c9ccd6" />
          <path d="M-8.6-24H8.6M-10-19H10M-8.6-14H8.6M-4.5-28V-10M0-29V-9M4.5-28V-10" stroke="#fff" strokeOpacity=".55" strokeWidth="1.1" />
        </g>
      </>
    ),
    シンセサイザー: (
      <>
        <rect x="0" y="11" width="64" height="43" rx="6" fill="#fff" />
        <rect x="2" y="13" width="60" height="39" rx="4" fill="#2b2b38" />
        <rect x="6" y="18" width="15" height="9" rx="1.5" fill="#56e0c8" />
        <circle cx="29" cy="22.5" r="3.8" fill="#ff5d73" />
        <circle cx="39.5" cy="22.5" r="3.8" fill="#ffd23f" />
        <circle cx="50" cy="22.5" r="3.8" fill="#5aa9ff" />
        <rect x="6" y="32" width="52" height="17" fill="#fff" />
        <path d="M14.7 32V49M23.3 32V49M32 32V49M40.7 32V49M49.3 32V49" stroke="#9a9aa8" strokeWidth="1.2" />
        <path d="M14.7 32V41M23.3 32V41M40.7 32V41M49.3 32V41" stroke="#17171d" strokeWidth="4.4" />
      </>
    ),
    パーカッション: (
      <>
        <g transform="rotate(-38 24 32)">
          <rect x="21.5" y="28" width="5" height="32" rx="2.5" fill="#c98a45" />
          <ellipse cx="24" cy="18" rx="11" ry="14" fill="#e5484d" />
          <path d="M13.5 16H34.500M13.5 21H34.5" stroke="#ffd23f" strokeWidth="2.6" />
          <ellipse cx="20" cy="10" rx="3" ry="4" fill="#fff" fillOpacity=".45" />
        </g>
        <g transform="rotate(38 40 32)">
          <rect x="37.5" y="28" width="5" height="32" rx="2.5" fill="#a86c2e" />
          <ellipse cx="40" cy="18" rx="11" ry="14" fill="#2f9e5b" />
          <path d="M29.5 16H50.500M29.5 21H50.5" stroke="#ffd23f" strokeWidth="2.6" />
          <ellipse cx="36" cy="10" rx="3" ry="4" fill="#fff" fillOpacity=".45" />
        </g>
      </>
    ),
    ピアノ: (
      <>
        <g fill="#fff" stroke="#fff" strokeWidth="4" strokeLinejoin="round">
          <path d="M10 30 50 3 55 6 57 30Z" />
          <path d="M5 30H57C61 30 61 41 56 43H5Z" />
          <path d="M10 43V60M52 43V60M31 43V56" strokeWidth="8" />
        </g>
        <path d="M10 30 50 3 55 6 57 30Z" fill="#3a3a44" />
        <path d="M14 30 50 6 53 30Z" fill="#6a6a78" />
        <path d="M33 30 41 14" stroke="#c9ccd6" strokeWidth="1.6" />
        <path d="M5 30H57C61 30 61 41 56 43H5Z" fill="#17171d" />
        <rect x="5" y="36" width="33" height="7" fill="#fff" />
        <path d="M10 36V40.500M15 36V40.500M20 36V40.500M25 36V40.500M30 36V40.500M34 36V40.5" stroke="#17171d" strokeWidth="2.2" />
        <path d="M10 43V60M52 43V60M31 43V56" stroke="#17171d" strokeWidth="4" />
        <circle cx="10" cy="60" r="2.4" fill="#f2b632" />
        <circle cx="52" cy="60" r="2.4" fill="#f2b632" />
      </>
    ),
    フルート: (
      <g transform="rotate(-45 32 32)">
        <rect x="-6" y="27.5" width="76" height="9" rx="3" fill="#b9bfcd" />
        <rect x="-6" y="27.5" width="76" height="3.6" rx="1.8" fill="#eceff5" />
        <rect x="12" y="26" width="4" height="12" fill="#e0b13c" />
        <rect x="52" y="26" width="4" height="12" fill="#e0b13c" />
        <rect x="0" y="25" width="8" height="5" rx="2.5" fill="#7f8798" />
        <circle cx="22" cy="27" r="3.6" fill="#7f8798" />
        <circle cx="30" cy="27" r="3.6" fill="#7f8798" />
        <circle cx="38" cy="27" r="3.6" fill="#7f8798" />
        <circle cx="46" cy="27" r="3.6" fill="#7f8798" />
        <circle cx="62" cy="27" r="3" fill="#7f8798" />
      </g>
    ),
    ベース: (
      <g transform="translate(33 31) rotate(45) scale(0.85)">
        <path d="M-3 12C-5 4-8-4-13-3-18-1-13 9-13 15-13 20-18 24-17 31-16 39-8 41.5 0 41.5 9 41.5 17 39 17 31 17 25 13 22 13 17 13 12 15 8 12 5 8 3 5 8 3 12Z" fill="#3f86ee" stroke="#1c4f9e" strokeWidth="2" />
        <path d="M4 14C8 12 9 17 8.5 21 8 26 12 30 10 35 6 38 3 34 3 28Z" fill="#fff" />
        <rect x="-6" y="19" width="12" height="4" rx="1" fill="#16161c" />
        <rect x="-6" y="27" width="12" height="4" rx="1" fill="#16161c" />
        <rect x="-6" y="34.5" width="12" height="3.6" rx="1" fill="#d9dbe3" />
        <rect x="-3" y="-34" width="6" height="50" fill="#5b3419" />
        <path d="M-3-33-5-45 3-46C5-46 4-40 3-33Z" fill="#3f86ee" stroke="#1c4f9e" strokeWidth="1.2" />
        <circle cx="-6.5" cy="-44" r="1.9" fill="#9aa0b0" />
        <circle cx="-6.5" cy="-41" r="1.9" fill="#9aa0b0" />
        <circle cx="-6.5" cy="-38" r="1.9" fill="#9aa0b0" />
        <circle cx="-6.5" cy="-35" r="1.9" fill="#9aa0b0" />
        <path d="M-1.5 -33V35" stroke="#f3f3f7" strokeWidth="0.9" />
        <path d="M1.5 -33V35" stroke="#f3f3f7" strokeWidth="0.9" />
      </g>
    ),
  })
)
