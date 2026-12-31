import { deckPiece, MIN_PIECES } from '@/lib/games/pieces'
import { difficultyRank } from '@/lib/courses/bank'
import { lastResult, loadProblems, loadLessonNav, type LessonNav } from '@/lib/courses/load'
import type { LastResult, Problem } from '@/lib/courses/problems'
import { composeSetWhere } from '@/lib/sets/visibility'
import type { Anchor } from './anchor'
import { cardsForMe } from './mine'
import { fromRow, type Section } from './sections'

export interface LearnSection extends Section {
  id: string
  read: boolean
}

/** One of the learner's own highlights, with what they asked about it. */
export interface MyHighlight extends Anchor {
  id: string
  /** Null when the owner has since removed the section. */
  sectionId: string | null
  color: string
  note: string
  answers: { id: string; question: string; answer: string }[]
}

/** One card of the lesson's deck. */
export interface FactCard {
  id: string
  front: string
  back: string
  sectionId: string | null
  last: LastResult
}

/** The lesson's deck, or null when it has none this viewer can read. */
export interface Deck {
  setId: string
  cards: number
  /** Enough short answers for a round of Match. */
  match: boolean
}

function deckOf(set: { id: string; cards: { term: string; definition: string }[] }): Deck {
  return { setId: set.id, cards: set.cards.length, match: set.cards.filter((c) => deckPiece(c)).length >= MIN_PIECES.match }
}

export async function loadDeck(viewerId: string | null, setId: string): Promise<Deck | null> {
  const { prisma } = await import('@/lib/db')
  const deck = await prisma.set.findFirst({ where: composeSetWhere(viewerId, { deckOfId: setId }), select: { id: true, cards: { select: { term: true, definition: true } } } })
  return deck && deck.cards.length > 0 ? deckOf(deck) : null
}

async function loadFacts(viewerId: string | null, setId: string): Promise<{ deck: Deck | null; facts: FactCard[] }> {
  const { prisma } = await import('@/lib/db')
  const deck = await prisma.set.findFirst({
    where: composeSetWhere(viewerId, { deckOfId: setId }),
    select: {
      id: true,
      cards: {
        where: cardsForMe(viewerId),
        orderBy: { position: 'asc' },
        select: { id: true, term: true, definition: true, lessonCard: { select: { sectionId: true } }, progress: { where: { userId: viewerId ?? '' }, select: { lastSeenAt: true, reps: true } } },
      },
    },
  })
  if (!deck || deck.cards.length === 0) return { deck: null, facts: [] }
  return {
    deck: deckOf(deck),
    facts: deck.cards.map((c) => ({ id: c.id, front: c.term, back: c.definition, sectionId: c.lessonCard?.sectionId ?? null, last: lastResult(c.progress[0]) })),
  }
}

export interface LearnPage {
  set: { id: string; title: string }
  isOwner: boolean
  sections: LearnSection[]
  deck: Deck | null
  facts: FactCard[]
  /** An interview question to attempt before reading, and again after. */
  opener: Problem | null
  /** A few more to finish on: untried first, easiest first. */
  tryThese: Problem[]
  cards: number
  note: string
  highlights: MyHighlight[]
  lesson: LessonNav | null
}

const TRY = 4

/** The same question every visit, whatever has been marked since: it is met
 *  before the lesson and again after it. Only a real interview question will
 *  do, so a set with no imported ones opens straight on the lesson. */
export function pickOpener(problems: readonly Problem[]): Problem | null {
  const asked = problems.filter((p) => p.labels && !p.labels.parentExternalId && p.question.length <= 200)
  const checkable = asked.filter((p) => p.labels!.answerKind !== 'guide')
  const rank = (p: Problem) => (p.labels!.core ? 0 : 10) + difficultyRank(p.labels!.difficulty)
  return [...(checkable.length > 0 ? checkable : asked)].sort((a, b) => rank(a) - rank(b))[0] ?? null
}

/** `/sets/[id]/learn`. Readable by whoever can read the set. */
export async function loadLearn(viewerId: string | null, setId: string): Promise<LearnPage | null> {
  const { prisma } = await import('@/lib/db')
  const set = await prisma.set.findFirst({
    where: composeSetWhere(viewerId, { id: setId }),
    select: {
      id: true, title: true, userId: true,
      lessonSections: { orderBy: { position: 'asc' }, include: { reads: { where: { userId: viewerId ?? '' }, select: { userId: true } } } },
      notes: { where: { userId: viewerId ?? '' }, select: { body: true } },
      highlights: {
        where: { userId: viewerId ?? '' },
        orderBy: { createdAt: 'asc' },
        select: { id: true, sectionId: true, start: true, quote: true, lead: true, color: true, note: true, answers: { orderBy: { createdAt: 'asc' }, select: { id: true, question: true, answer: true } } },
      },
    },
  })
  if (!set) return null
  const [problems, lesson, { deck, facts }] = await Promise.all([loadProblems(viewerId, { setId, ...cardsForMe(viewerId) }), loadLessonNav(viewerId, setId), loadFacts(viewerId, setId)])
  const opener = pickOpener(problems)
  // Stories need writing, not checking; they stay on the problem page.
  const quick = problems.filter((p) => p !== opener && p.labels?.answerKind !== 'guide' && !p.labels?.parentExternalId)
  const pool = quick.length > 0 ? quick : problems.filter((p) => p !== opener)
  return {
    set: { id: set.id, title: set.title },
    isOwner: viewerId !== null && set.userId === viewerId,
    sections: set.lessonSections.map((s) => ({ id: s.id, read: s.reads.length > 0, ...fromRow(s) })),
    deck,
    facts,
    opener,
    tryThese: [...pool.filter((p) => p.last === null), ...pool.filter((p) => p.last === 'missed'), ...pool.filter((p) => p.last === 'got')].slice(0, TRY),
    cards: problems.length,
    note: set.notes[0]?.body ?? '',
    highlights: set.highlights,
    lesson,
  }
}

export interface LessonEditPage {
  set: { id: string; title: string }
  sections: (Section & { id: string })[]
  /** The owner's notes, to start a lesson from. */
  notes: { id: string; title: string; body: string }[]
}

export async function loadLessonEditor(ownerId: string, setId: string): Promise<LessonEditPage | null> {
  const { prisma } = await import('@/lib/db')
  const set = await prisma.set.findFirst({
    where: { id: setId, userId: ownerId },
    select: { id: true, title: true, lessonSections: { orderBy: { position: 'asc' } } },
  })
  if (!set) return null
  const notes = await prisma.studyNote.findMany({ where: { userId: ownerId }, orderBy: { updatedAt: 'desc' }, take: 100, select: { id: true, title: true, body: true } })
  return { set: { id: set.id, title: set.title }, sections: set.lessonSections.map((s) => ({ id: s.id, ...fromRow(s) })), notes }
}
