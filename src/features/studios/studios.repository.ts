// いつもの店のデータベースの読み書き。
import { prisma } from '@/lib/prisma'

/** 足した順 */
export async function findUsualIds(): Promise<string[]> {
  const rows = await prisma.usualStudio.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } })
  return rows.map(({ id }) => id)
}

export async function addUsual(id: string): Promise<void> {
  await prisma.usualStudio.createMany({ data: [{ id }], skipDuplicates: true })
}

export async function removeUsual(id: string): Promise<void> {
  await prisma.usualStudio.deleteMany({ where: { id } })
}
