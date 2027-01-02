export function isLocalDatabaseUrl(databaseUrl: string | undefined): boolean
export function assertLocalDatabase(databaseUrl: string | undefined): void
export function databaseHostOf(databaseUrl: string | undefined): string
export function confirmDatabase(databaseUrl: string | undefined, confirmHost: string | null): string
