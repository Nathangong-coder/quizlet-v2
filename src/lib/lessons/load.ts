import { loadProblems, loadLessonNav, type LessonNav } from '@/lib/courses/load'
import type { Problem } from '@/lib/courses/problems'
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

export interface LearnPage {
  set: { id: string; title: string }
  isOwner: boolean
  sections: LearnSection[]
  /** A few problems to finish on: untried first, easiest first. */
  tryThese: Problem[]
  cards: number
  note: string
  highlights: MyHighlight[]
  lesson: LessonNav | null
}

const TRY = 5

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
  const [problems, lesson] = await Promise.all([loadProblems(viewerId, { setId, ...cardsForMe(viewerId) }), loadLessonNav(viewerId, setId)])
  // Stories need writing, not checking; they stay on the problem page.
  const quick = problems.filter((p) => p.labels?.answerKind !== 'guide' && !p.labels?.parentExternalId)
  const pool = quick.length > 0 ? quick : problems
  return {
    set: { id: set.id, title: set.title },
    isOwner: viewerId !== null && set.userId === viewerId,
    sections: set.lessonSections.map((s) => ({ id: s.id, read: s.reads.length > 0, ...fromRow(s) })),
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
