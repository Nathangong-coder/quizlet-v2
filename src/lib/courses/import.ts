import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { CATEGORY_PALETTE, normalizeCategoryName } from '@/lib/cards/categories'
import { planDeck, writeDecks, type DecksFile, type DeckTarget } from '@/lib/lessons/deck'
import { fromRow, type LessonsFile } from '@/lib/lessons/sections'
import { sameSections, sectionsHash, writeSections } from '@/lib/lessons/write'
import type { SetVisibility } from '@/lib/sets/visibility'
import type { BankFile, BankRef } from './bank'
import { rewriteCardSide } from './card-text'
import { planLessons, type Curriculum, type PlannedLesson } from './curriculum'
import { planImport, type ExistingCard, type ImportPlan, type SourceFields } from './plan'

/**
 * Carries out an import plan. One transaction: a half-imported course is worse
 * than none. No AI call is made here or triggered by it.
 */

export interface ImportOptions {
  userId: string
  bank: BankFile
  curriculum: Curriculum
  /** Teaching text by lesson key. Left out: no lesson text is touched. */
  lessons?: LessonsFile
  /** Short cards by lesson key and section. Left out: no deck is touched. */
  decks?: DecksFile
  coreOnly?: boolean
  dryRun?: boolean
  /** For sets this run creates. Sets that exist keep whatever the owner chose. */
  visibility?: Extract<SetVisibility, 'private' | 'members'>
}

export interface ImportReport {
  courseId: string | null
  lessons: number
  created: number
  updated: number
  unchanged: number
  archived: number
  restored: number
  moved: number
  /** Questions whose newer bank answer was NOT applied over the owner's. */
  keptAnswers: string[]
  /** Lessons whose teaching text was written or replaced. */
  taught: number
  /** Lessons whose newer text was NOT applied over the owner's edits. */
  keptLessons: string[]
  /** Lessons with a deck of short cards, and what changed in them. */
  decks: number
  deckCards: number
  deckCardsUpdated: number
  deckCardsKept: string[]
}

const CHUNK = 500

function chunks<T>(rows: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK))
  return out
}

function columns(s: SourceFields) {
  return { ...s, refs: s.refs as unknown as Prisma.InputJsonValue }
}

/** `--core-only`: core questions, plus the sub-questions of core questions
 *  only when they are core themselves. */
export function selectQuestions(bank: BankFile, coreOnly: boolean) {
  return coreOnly ? bank.questions.filter((q) => q.core) : bank.questions
}

interface TextPlan {
  write: { key: string; hash: string }[]
  kept: string[]
}

function report(courseId: string | null, lessons: PlannedLesson[], plan: ImportPlan, text: TextPlan, decks: DeckTarget[]): ImportReport {
  return {
    courseId,
    lessons: lessons.length,
    created: plan.creates.length,
    updated: plan.changes.filter((c) => c.term !== undefined || c.definition !== undefined || c.source).length,
    unchanged: plan.unchanged,
    archived: plan.archive.length,
    restored: plan.changes.filter((c) => c.restore).length,
    moved: plan.changes.filter((c) => c.move && !c.restore).length,
    keptAnswers: plan.changes.filter((c) => c.keptAnswer).map((c) => c.externalId),
    taught: text.write.length,
    keptLessons: text.kept,
    decks: decks.length,
    deckCards: decks.reduce((n, d) => n + d.plan.create.length, 0),
    deckCardsUpdated: decks.reduce((n, d) => n + d.plan.rewrite.length, 0),
    deckCardsKept: decks.flatMap((d) => d.plan.kept),
  }
}

export async function importCourse(prisma: PrismaClient, opts: ImportOptions): Promise<ImportReport> {
  const { userId, bank, curriculum } = opts
  const coreOnly = opts.coreOnly ?? false
  const lessons = planLessons(curriculum, selectQuestions(bank, coreOnly))

  const course = await prisma.course.findUnique({
    where: { userId_key: { userId, key: curriculum.key } },
    include: {
      lessons: {
        include: {
          set: {
            select: {
              visibility: true,
              lessonSections: { orderBy: { position: 'asc' } },
              deck: { select: { id: true, cards: { where: { lessonCard: { isNot: null } }, select: { id: true, term: true, definition: true, lessonCard: true } } } },
            },
          },
        },
      },
      cardSources: { include: { card: { select: { setId: true, term: true, definition: true } } } },
    },
  })
  const setIdByLesson = new Map((course?.lessons ?? []).map((l) => [l.key, l.setId]))
  const existing: ExistingCard[] = (course?.cardSources ?? []).map((s) => ({
    cardId: s.cardId,
    setId: s.card.setId,
    term: s.card.term,
    definition: s.card.definition,
    termHash: s.termHash,
    answerHash: s.answerHash,
    labelsEdited: s.labelsEditedAt !== null,
    reviewed: s.reviewedAt !== null,
    archived: s.archivedAt !== null,
    source: {
      externalId: s.externalId,
      parentExternalId: s.parentExternalId,
      category: s.category,
      topic: s.topic,
      subtopic: s.subtopic,
      difficulty: s.difficulty,
      questionType: s.questionType,
      core: s.core,
      answerKind: s.answerKind,
      variants: s.variants,
      refs: (s.refs ?? []) as unknown as BankRef[],
      banks: s.banks,
      tags: s.tags,
    },
  }))

  // New lesson sets need ids before the plan can say which cards move, so the
  // ids are chosen here and only written below.
  const newLessons = lessons.filter((l) => !setIdByLesson.has(l.key))
  for (const l of newLessons) setIdByLesson.set(l.key, randomUUID())

  const plan = planImport({ lessons, existing, setIdByLesson, archiveMissing: !coreOnly })

  // The same rule as an answer: text that still matches the last import follows
  // the file, and text the owner has changed is theirs.
  const text: TextPlan = { write: [], kept: [] }
  const rowByKey = new Map((course?.lessons ?? []).map((l) => [l.key, l]))
  for (const l of lessons) {
    const next = opts.lessons?.[l.key]
    if (!next) continue
    const hash = sectionsHash(next)
    const old = rowByKey.get(l.key)
    const live = old?.set.lessonSections.map(fromRow) ?? []
    const untouched = old?.sectionsHash ? sectionsHash(live) === old.sectionsHash : live.length === 0
    if (!untouched) { if (hash !== old!.sectionsHash) text.kept.push(l.title) }
    else if (hash !== old?.sectionsHash) text.write.push({ key: l.key, hash })
  }

  // A new lesson joins the course on the same terms as the rest of it, but
  // only if the rest agree; otherwise private.
  const inherited = new Set((course?.lessons ?? []).map((l) => l.set.visibility))
  const visibility = opts.visibility ?? (inherited.size === 1 && inherited.has('members') ? 'members' : 'private')

  const decks: DeckTarget[] = lessons.flatMap((l) => {
    const deck = opts.decks?.[l.key]
    if (!deck) return []
    const set = rowByKey.get(l.key)?.set
    const existing = set?.deck
      ? { id: set.deck.id, cards: set.deck.cards.map((c) => ({ cardId: c.id, term: c.term, definition: c.definition, key: c.lessonCard!.key, textHash: c.lessonCard!.textHash, sectionId: c.lessonCard!.sectionId })) }
      : null
    // Never more open than a link: a deck must not turn up in Browse on its own.
    const seen = set?.visibility ?? visibility
    return [{ setId: setIdByLesson.get(l.key)!, title: l.title, subject: l.subject, visibility: seen === 'public' ? 'link' : seen, deck, titles: (opts.lessons?.[l.key] ?? []).map((s) => s.title), existing, plan: planDeck(existing?.cards ?? [], deck) }]
  })
  if (opts.dryRun) return report(course?.id ?? null, lessons, plan, text, decks)

  const courseId = await prisma.$transaction(
    async (tx) => {
      const facts = {
        title: curriculum.title,
        description: curriculum.description,
        bankVersion: bank.version ?? null,
        importedAt: new Date(),
        notes: bank.notes as unknown as Prisma.InputJsonValue,
      }
      const { id } = await tx.course.upsert({
        where: { userId_key: { userId, key: curriculum.key } },
        create: { userId, key: curriculum.key, ...facts },
        update: facts,
        select: { id: true },
      })

      if (newLessons.length > 0) {
        await tx.set.createMany({
          data: newLessons.map((l) => ({
            id: setIdByLesson.get(l.key)!,
            userId,
            title: `${l.moduleTitle}: ${l.title}`,
            description: `One lesson of ${curriculum.title}.`,
            subject: l.subject,
            visibility,
          })),
        })
      }
      const oldLessons = new Map((course?.lessons ?? []).map((l) => [l.key, l]))
      const lessonRow = (l: PlannedLesson) => ({
        title: l.title, moduleKey: l.moduleKey, moduleTitle: l.moduleTitle, moduleSummary: l.moduleSummary,
        modulePosition: l.modulePosition, position: l.position, keyIdeas: l.keyIdeas,
      })
      if (newLessons.length > 0) {
        await tx.courseLesson.createMany({
          data: newLessons.map((l) => ({ courseId: id, setId: setIdByLesson.get(l.key)!, key: l.key, ...lessonRow(l) })),
        })
      }
      for (const l of lessons) {
        const old = oldLessons.get(l.key)
        if (!old) continue
        const next = lessonRow(l)
        const same = (Object.keys(next) as (keyof typeof next)[]).every((k) => JSON.stringify(next[k]) === JSON.stringify(old[k]))
        if (!same) await tx.courseLesson.update({ where: { id: old.id }, data: next })
      }

      // --- teaching text -------------------------------------------------
      for (const { key, hash } of text.write) {
        // A reworded or renamed section is the same one: it keeps who has read it.
        await writeSections(tx, setIdByLesson.get(key)!, sameSections(rowByKey.get(key)?.set.lessonSections ?? [], opts.lessons![key]))
        await tx.courseLesson.update({ where: { courseId_key: { courseId: id, key } }, data: { sectionsHash: hash } })
      }

      await writeDecks(tx, userId, decks)

      // --- cards ---------------------------------------------------------
      const tagsByCard = new Map<string, { setId: string; tags: string[] }>()
      const lastPosition = new Map<string, number>()
      if (plan.creates.length > 0 || plan.changes.some((c) => c.move)) {
        const rows = await tx.card.groupBy({ by: ['setId'], where: { setId: { in: [...setIdByLesson.values()] } }, _max: { position: true } })
        for (const r of rows) lastPosition.set(r.setId, r._max.position ?? -1)
      }
      const nextPosition = (setId: string) => {
        const p = (lastPosition.get(setId) ?? -1) + 1
        lastPosition.set(setId, p)
        return p
      }

      const creates = plan.creates.map((c) => {
        const setId = setIdByLesson.get(c.lessonKey)!
        const cardId = randomUUID()
        if (c.source.tags.length > 0) tagsByCard.set(cardId, { setId, tags: c.source.tags })
        return { c, setId, cardId, position: nextPosition(setId) }
      })
      for (const batch of chunks(creates)) {
        await tx.card.createMany({
          data: batch.map(({ c, setId, cardId, position }) => ({
            id: cardId, setId, position, term: c.term, definition: c.definition,
          })),
        })
        await tx.cardSource.createMany({
          data: batch.map(({ c, cardId }) => ({
            cardId, courseId: id, termHash: c.termHash, answerHash: c.answerHash, ...columns(c.source),
          })),
        })
      }

      const oldTags = new Map(existing.map((e) => [e.cardId, e.source.tags]))
      for (const c of plan.changes) {
        const setId = setIdByLesson.get(c.lessonKey)!
        if (c.term !== undefined) await rewriteCardSide(tx, c.cardId, 'term', c.term)
        if (c.definition !== undefined) await rewriteCardSide(tx, c.cardId, 'definition', c.definition)
        if (c.move) await tx.card.update({ where: { id: c.cardId }, data: { setId, position: nextPosition(setId) } })
        if (c.source || c.restore) {
          await tx.cardSource.update({
            where: { cardId: c.cardId },
            data: {
              ...(c.source ? { ...columns(c.source), termHash: c.source.termHash, answerHash: c.source.answerHash } : {}),
              ...(c.restore ? { archivedAt: null } : {}),
            },
          })
        }
        const tags = c.source?.tags ?? oldTags.get(c.cardId) ?? []
        if (c.move) {
          // Categories belong to a set; the ones it had stay behind.
          await tx.cardCategoryAssignment.deleteMany({ where: { cardId: c.cardId } })
          tagsByCard.set(c.cardId, { setId, tags })
        } else if (c.tagsChanged) {
          const dropped = (oldTags.get(c.cardId) ?? []).filter((t) => !tags.includes(t)).map(normalizeCategoryName)
          await tx.cardCategoryAssignment.deleteMany({ where: { cardId: c.cardId, category: { normalizedName: { in: dropped } } } })
          tagsByCard.set(c.cardId, { setId, tags })
        }
      }

      if (plan.archive.length > 0) {
        const cardIds = plan.archive.map((a) => a.cardId)
        let archiveSetId = course?.archiveSetId ?? null
        if (!archiveSetId) {
          const set = await tx.set.create({
            data: { userId, title: `${curriculum.title}: retired questions`, description: 'Questions no longer in the bank, kept with their study history.', visibility: 'private' },
            select: { id: true },
          })
          archiveSetId = set.id
          await tx.course.update({ where: { id }, data: { archiveSetId } })
        }
        await tx.cardCategoryAssignment.deleteMany({ where: { cardId: { in: cardIds } } })
        await tx.card.updateMany({ where: { id: { in: cardIds } }, data: { setId: archiveSetId } })
        await tx.cardSource.updateMany({ where: { cardId: { in: cardIds } }, data: { archivedAt: new Date() } })
      }

      await assignTags(tx, tagsByCard)
      return id
    },
    { maxWait: 30_000, timeout: 600_000 },
  )

  return report(courseId, lessons, plan, text, decks)
}

/** Bank tags become the set's categories, so the existing category filters in
 *  Review, Quiz and the games work on them with no new code. */
async function assignTags(tx: Prisma.TransactionClient, tagsByCard: Map<string, { setId: string; tags: string[] }>) {
  const wanted = [...tagsByCard.values()].filter((v) => v.tags.length > 0)
  if (wanted.length === 0) return
  const setIds = [...new Set(wanted.map((v) => v.setId))]
  const have = await tx.cardCategory.findMany({ where: { setId: { in: setIds } }, select: { id: true, setId: true, normalizedName: true } })
  const key = (setId: string, tag: string) => `${setId} ${normalizeCategoryName(tag)}`
  const ids = new Map(have.map((c) => [`${c.setId} ${c.normalizedName}`, c.id]))
  const countBySet = new Map<string, number>()
  for (const c of have) countBySet.set(c.setId, (countBySet.get(c.setId) ?? 0) + 1)

  const create: Prisma.CardCategoryCreateManyInput[] = []
  for (const { setId, tags } of wanted) {
    for (const tag of tags) {
      if (ids.has(key(setId, tag))) continue
      const n = countBySet.get(setId) ?? 0
      countBySet.set(setId, n + 1)
      const id = randomUUID()
      ids.set(key(setId, tag), id)
      create.push({ id, setId, name: tag.trim(), normalizedName: normalizeCategoryName(tag), color: CATEGORY_PALETTE[n % CATEGORY_PALETTE.length] })
    }
  }
  for (const batch of chunks(create)) await tx.cardCategory.createMany({ data: batch })

  const links = [...tagsByCard].flatMap(([cardId, { setId, tags }]) => [...new Set(tags.map((t) => ids.get(key(setId, t))!))].map((categoryId) => ({ cardId, categoryId })))
  for (const batch of chunks(links)) await tx.cardCategoryAssignment.createMany({ data: batch, skipDuplicates: true })
}
