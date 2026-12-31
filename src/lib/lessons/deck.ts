import { createHash, randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { rewriteCardSide } from '@/lib/courses/card-text'

/**
 * A lesson's deck: short cards on what each section taught, kept as a set of
 * its own (`Set.deckOfId`) so every way of studying a set works on it. The
 * importer writes them from a committed file; the owner may edit them after.
 */

const text = (max: number) => z.string().trim().min(1).max(max)
const CardTuple = z.tuple([text(80), text(200), text(300)])

/** The committed file: lesson key -> section title -> [key, front, back]. */
export const DecksFileSchema = z.record(z.string(), z.record(z.string(), z.array(CardTuple).min(1)))
export type DecksFile = z.infer<typeof DecksFileSchema>

export const deckTitle = (lesson: string) => `${lesson}: key facts`

export const cardHash = (term: string, definition: string) => createHash('sha256').update(JSON.stringify([term, definition])).digest('hex').slice(0, 32)

export interface DeckCard {
  cardId: string
  key: string
  term: string
  definition: string
  textHash: string
  sectionId: string | null
}

export interface DeckPlan {
  create: { key: string; term: string; definition: string; section: string }[]
  rewrite: { cardId: string; term: string; definition: string }[]
  /** Text the owner has changed, which the file no longer matches. */
  kept: string[]
  /** Gone from the file, and still worded as we wrote them. */
  drop: string[]
}

/** What an import would do to one deck. Pure. */
export function planDeck(existing: readonly DeckCard[], next: DecksFile[string]): DeckPlan {
  const plan: DeckPlan = { create: [], rewrite: [], kept: [], drop: [] }
  const byKey = new Map(existing.map((c) => [c.key, c]))
  for (const [section, cards] of Object.entries(next)) {
    for (const [key, term, definition] of cards) {
      const old = byKey.get(key)
      byKey.delete(key)
      if (!old) { plan.create.push({ key, term, definition, section }); continue }
      const hash = cardHash(term, definition)
      if (hash === old.textHash) continue
      if (cardHash(old.term, old.definition) === old.textHash) plan.rewrite.push({ cardId: old.cardId, term, definition })
      else plan.kept.push(key)
    }
  }
  for (const c of byKey.values()) if (cardHash(c.term, c.definition) === c.textHash) plan.drop.push(c.cardId)
  return plan
}

export interface DeckTarget {
  /** The lesson's own set. */
  setId: string
  title: string
  subject: string | null
  visibility: string
  deck: DecksFile[string]
  /** The committed lesson's section titles, in order: what `deck` is filed under. */
  titles: string[]
  existing: { id: string; cards: DeckCard[] } | null
  plan: DeckPlan
}

/** Write every deck of a course. The caller owns authorization and the transaction. */
export async function writeDecks(tx: Prisma.TransactionClient, userId: string, targets: readonly DeckTarget[]): Promise<void> {
  if (targets.length === 0) return
  const deckId = new Map(targets.map((t) => [t.setId, t.existing?.id ?? randomUUID()]))
  const fresh = targets.filter((t) => !t.existing)
  if (fresh.length > 0) {
    await tx.set.createMany({
      data: fresh.map((t) => ({ id: deckId.get(t.setId)!, userId, deckOfId: t.setId, title: deckTitle(t.title), description: 'Short cards to practice right after the lesson.', subject: t.subject, visibility: t.visibility })),
    })
  }

  const sections = await tx.lessonSection.findMany({ where: { setId: { in: targets.map((t) => t.setId) } }, orderBy: { position: 'asc' }, select: { id: true, setId: true, title: true } })
  // By title; and where the owner kept their own version, by place, as long as
  // it still has as many sections.
  const sectionId = new Map<string, string>()
  for (const t of targets) {
    const rows = sections.filter((s) => s.setId === t.setId)
    if (rows.length === t.titles.length) t.titles.forEach((title, i) => sectionId.set(`${t.setId} ${title}`, rows[i].id))
    for (const s of rows) sectionId.set(`${s.setId} ${s.title}`, s.id)
  }

  const cards: Prisma.CardCreateManyInput[] = []
  const links: Prisma.LessonCardCreateManyInput[] = []
  for (const t of targets) {
    let position = t.existing?.cards.length ?? 0
    for (const c of t.plan.create) {
      const id = randomUUID()
      cards.push({ id, setId: deckId.get(t.setId)!, position: position++, term: c.term, definition: c.definition })
      links.push({ cardId: id, key: c.key, sectionId: sectionId.get(`${t.setId} ${c.section}`) ?? null, textHash: cardHash(c.term, c.definition) })
    }
    for (const c of t.plan.rewrite) {
      await rewriteCardSide(tx, c.cardId, 'term', c.term)
      await rewriteCardSide(tx, c.cardId, 'definition', c.definition)
      await tx.lessonCard.update({ where: { cardId: c.cardId }, data: { textHash: cardHash(c.term, c.definition) } })
    }
    // A card someone has studied stays, with its history.
    if (t.plan.drop.length > 0) await tx.card.deleteMany({ where: { id: { in: t.plan.drop }, progress: { none: {} }, responses: { none: {} } } })
    // Point each card at its section again: sections can be renamed or replaced.
    const old = new Map(t.existing?.cards.map((c) => [c.key, c]))
    for (const [title, rows] of Object.entries(t.deck)) {
      const to = sectionId.get(`${t.setId} ${title}`)
      const moved = rows.flatMap(([key]) => { const c = old.get(key); return c && to && c.sectionId !== to ? [c.cardId] : [] })
      if (moved.length > 0) await tx.lessonCard.updateMany({ where: { cardId: { in: moved } }, data: { sectionId: to } })
    }
  }
  if (cards.length > 0) {
    await tx.card.createMany({ data: cards })
    await tx.lessonCard.createMany({ data: links })
  }
}
