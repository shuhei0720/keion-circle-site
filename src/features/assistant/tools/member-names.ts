// AI が名前で伝えてきたメンバーを探す。
import { ValidationError } from '@/lib/errors'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName, tightName, type PersonRef } from '@/features/members/members.types'

/** 名前の一覧からメンバーを探す。だれのことか決められない名前があれば、断って理由を返す */
export async function findMembersByName(names: string[]): Promise<PersonRef[]> {
  const members = await listActiveMembers()
  return names.map((raw) => {
    const name = raw.trim()
    const same = members.filter((member) => displayName(member) === name)
    // 活動報告の本文には、姓と名の間をつめた名前が入っている
    const exact = same.length > 0 ? same : members.filter((member) => tightName(displayName(member)) === tightName(name))
    const found = exact.length > 0 ? exact : members.filter((member) => displayName(member).includes(name))
    if (!name || found.length === 0) throw new ValidationError(`「${name}」というメンバーが見つかりません。list_members で名前を調べてください`)
    if (exact.length > 1) throw new ValidationError(`「${name}」という名前のメンバーが${exact.length}人いて、見分けられません。どちらかの人がマイページで名前を変えると選べます、と利用者に伝えてください`)
    if (found.length > 1) throw new ValidationError(`「${name}」に当てはまるメンバーが${found.length}人います。だれのことか、利用者に確かめてください`)
    return found[0]
  })
}
