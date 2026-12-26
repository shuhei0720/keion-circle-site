/** 1回に頼む数（サーバーの上限） */
const AT_ONCE = 20

/** 送ったのに使わなかった写真と動画を、保存先に残さない。使われているものは、サーバーが確かめて消さない */
export function discardInBatches(discard: (urls: string[]) => Promise<void>, urls: string[]): void {
  for (let i = 0; i < urls.length; i += AT_ONCE) void discard(urls.slice(i, i + AT_ONCE)).catch(() => undefined)
}
