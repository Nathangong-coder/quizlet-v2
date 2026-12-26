import { createHash } from 'node:crypto'
import { answerText, distinctBanks, type BankQuestion } from './bank'
import type { PlannedLesson } from './curriculum'

/**
 * What an import would do, as data. Pure, so `--dry-run` and the real run are
 * the same function and the merge rules can be tested without a database.
 *
 * THE RULES, all keyed on the question's id and never on its text:
 *  - New question           -> a card in its lesson's set.
 *  - Question text changed  -> the card follows the bank.
 *  - Answer changed         -> the card follows the bank UNLESS the owner has
 *                              edited or approved the answer. Theirs wins.
 *  - Labels changed         -> follow the bank unless the owner set them.
 *  - Question gone          -> the card moves to the archive set. It is never
 *                              deleted: study history hangs off the card row.
 *  - Question back again    -> the card moves back.
 */

export function textHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 32)
}

/** The CardSource columns the bank decides. */
export interface SourceFields {
  externalId: string
  parentExternalId: string | null
  category: string
  topic: string
  subtopic: string | null
  difficulty: string
  questionType: string
  core: boolean
  answerKind: string
  variants: string[]
  refs: BankQuestion['refs']
  banks: string[]
  tags: string[]
}

export interface ExistingCard {
  cardId: string
  setId: string
  term: string
  definition: string
  termHash: string
  answerHash: string
  labelsEdited: boolean
  reviewed: boolean
  archived: boolean
  source: SourceFields
}

export interface CardCreate {
  externalId: string
  lessonKey: string
  term: string
  definition: string
  termHash: string
  answerHash: string
  source: SourceFields
}

export interface CardChange {
  cardId: string
  externalId: string
  lessonKey: string
  /** Present only when that side's text must be rewritten. */
  term?: string
  definition?: string
  /** Present only when a source column changed. */
  source?: SourceFields & { termHash: string; answerHash: string }
  tagsChanged: boolean
  /** The lesson's set is not the set the card is in. */
  move: boolean
  restore: boolean
  /** The bank has a newer answer and the owner's was kept. */
  keptAnswer: boolean
}

export interface ImportPlan {
  creates: CardCreate[]
  changes: CardChange[]
  archive: { cardId: string; externalId: string }[]
  unchanged: number
}

export function sourceFields(q: BankQuestion): SourceFields {
  return {
    externalId: q.id,
    parentExternalId: q.parent ?? null,
    category: q.category,
    topic: q.topic,
    subtopic: q.subtopic ?? null,
    difficulty: q.difficulty,
    questionType: q.type,
    core: q.core,
    answerKind: q.answerKind,
    variants: q.variants,
    refs: q.refs,
    banks: distinctBanks(q.refs),
    tags: q.tags,
  }
}

/** Key-order-free: Postgres returns a jsonb object's keys in its own order. */
function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  )
}

export function planImport(input: {
  lessons: readonly PlannedLesson[]
  existing: readonly ExistingCard[]
  /** Lesson key -> the set it already has. */
  setIdByLesson: ReadonlyMap<string, string>
  /** False for a partial import (`--core-only`): a question that was filtered
   *  out is not a question that went away. */
  archiveMissing: boolean
}): ImportPlan {
  const existing = new Map(input.existing.map((c) => [c.source.externalId, c]))
  const seen = new Set<string>()
  const plan: ImportPlan = { creates: [], changes: [], archive: [], unchanged: 0 }

  for (const lesson of input.lessons) {
    for (const q of lesson.questions) {
      seen.add(q.id)
      const term = q.q.trim()
      const definition = answerText(q)
      const termHash = textHash(term)
      const answerHash = textHash(definition)
      const fields = sourceFields(q)
      const card = existing.get(q.id)
      if (!card) {
        plan.creates.push({ externalId: q.id, lessonKey: lesson.key, term, definition, termHash, answerHash, source: fields })
        continue
      }

      const labels = card.labelsEdited ? { difficulty: card.source.difficulty, questionType: card.source.questionType } : {}
      const next: SourceFields = { ...fields, ...labels }
      const termChanged = termHash !== card.termHash && term !== card.term
      const answerMoved = answerHash !== card.answerHash && definition !== card.definition
      const ownersAnswer = card.reviewed || textHash(card.definition) !== card.answerHash
      const sourceChanged =
        termHash !== card.termHash || answerHash !== card.answerHash || canonical(next) !== canonical(card.source)
      const move = input.setIdByLesson.get(lesson.key) !== card.setId

      if (!sourceChanged && !move && !card.archived) {
        plan.unchanged++
        continue
      }
      plan.changes.push({
        cardId: card.cardId,
        externalId: q.id,
        lessonKey: lesson.key,
        ...(termChanged ? { term } : {}),
        ...(answerMoved && !ownersAnswer ? { definition } : {}),
        ...(sourceChanged ? { source: { ...next, termHash, answerHash } } : {}),
        tagsChanged: canonical(next.tags) !== canonical(card.source.tags),
        move,
        restore: card.archived,
        keptAnswer: answerMoved && ownersAnswer,
      })
    }
  }

  if (input.archiveMissing) {
    for (const card of input.existing) {
      if (!seen.has(card.source.externalId) && !card.archived) {
        plan.archive.push({ cardId: card.cardId, externalId: card.source.externalId })
      }
    }
  }
  return plan
}
