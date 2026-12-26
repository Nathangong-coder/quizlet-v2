/**
 * What one learner has taken out of their own studying, as Prisma `where`
 * fragments. PREFERENCES, never guards: spread them into a read the caller has
 * already scoped with `readableSetWhere`.
 */
export function cardsForMe(viewerId: string | null): Record<string, unknown> {
  return viewerId ? { leftOutBy: { none: { userId: viewerId } } } : {}
}

export function lessonsForMe(viewerId: string | null): Record<string, unknown> {
  return viewerId ? { leftOutBy: { none: { userId: viewerId } } } : {}
}
