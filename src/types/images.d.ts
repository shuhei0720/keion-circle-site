// 画像を import したときの型。next-env.d.ts にも同じ宣言があるが、ビルドするまで作られないので、
// 取り出したばかりの状態（CI の型チェックなど）でも通るように、ここにも書いておく
/// <reference types="next/image-types/global" />
