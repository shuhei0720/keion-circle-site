// service で使う認可の確認。許されない操作は ForbiddenError を投げる。
import { ForbiddenError } from '@/lib/errors'
import { isAdminRole, isSiteAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'

export function assertAdmin(actor: Actor): void {
  if (!isAdminRole(actor.role)) throw new ForbiddenError('管理者だけが行える操作です')
}

export function assertSiteAdmin(actor: Actor): void {
  if (!isSiteAdminRole(actor.role)) throw new ForbiddenError('サイト管理者だけが行える操作です')
}

/** 本人か管理者であることを確かめる（コメントの削除など） */
export function assertOwnerOrAdmin(actor: Actor, ownerId: string | null): void {
  if (actor.id !== ownerId && !isAdminRole(actor.role)) throw new ForbiddenError()
}
