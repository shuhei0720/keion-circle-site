import { deleteByTitle, withDatabase } from './database'
import { E2E_PREFIX, E2E_SIGNUP_DOMAIN } from './users'

/** E2E テストの後始末。テストが作ったデータ（題名が「E2E 」で始まるもの）と、使い捨ての利用者だけを消す */
async function globalTeardown() {
  await withDatabase(async (prisma) => {
    await deleteByTitle(prisma, { startsWith: E2E_PREFIX })
    // 使わずに残ったリンク（`種類:利用者のID`）も、利用者と一緒に消す
    const users = await prisma.user.findMany({ where: { email: { endsWith: E2E_SIGNUP_DOMAIN } }, select: { id: true } })
    await prisma.verificationToken.deleteMany({ where: { identifier: { in: users.flatMap(({ id }) => [`verify:${id}`, `reset:${id}`]) } } })
    await prisma.user.deleteMany({ where: { email: { endsWith: E2E_SIGNUP_DOMAIN } } })
  })
}

export default globalTeardown
