import { cardsForMe, lessonsForMe } from '@/lib/lessons/mine'
import { composeSetWhere, readableSetWhere } from '@/lib/sets/visibility'
import { BankNoteSchema, stripGuideLabel, type BankNote, type BankRef } from './bank'
import { askedAt, facet, matchesPractice, pickPractice, type LastResult, type PracticeFilters, type PracticeRow, type Problem } from './problems'

/**
 * Reads for the course pages. A course has no visibility of its own: a lesson
 * appears to exactly the people who can read its set, and a course appears to
 * whoever can read at least one lesson. Totals count only what this learner has
 * kept: lessons and cards they left out are out of the numbers too.
 */

export interface Tally {
  cards: number
  tried: number
  /** Right the last time it was tried. */
  got: number
}

export interface CourseSummary extends Tally {
  id: string
  title: string
  description: string | null
  isOwner: boolean
  lessons: number
}

export interface CourseLessonRow extends Tally {
  id: string
  leftOut: boolean
  sections: number
  sectionsRead: number
  setId: string
  title: string
  keyIdeas: string[]
}

export interface CourseModule {
  key: string
  title: string
  summary: string | null
  lessons: CourseLessonRow[]
}

export interface CourseDetail extends Tally {
  id: string
  title: string
  description: string | null
  isOwner: boolean
  /** The one visibility all its lessons share, or null when they differ. */
  visibility: string | null
  modules: CourseModule[]
  notes: BankNote[]
  reviewed: number
}

/** `reps` is the current run of correct answers: 0 means the last one was not. */
export function lastResult(p: { lastSeenAt: Date | null; reps: number } | undefined): LastResult {
  if (!p?.lastSeenAt) return null
  return p.reps > 0 ? 'got' : 'missed'
}

async function tallies(viewerId: string, setIds: string[]): Promise<Map<string, Tally>> {
  const { prisma } = await import('@/lib/db')
  const [counts, progress] = await Promise.all([
    prisma.card.groupBy({ by: ['setId'], where: { setId: { in: setIds }, ...cardsForMe(viewerId) }, _count: { _all: true } }),
    prisma.cardProgress.findMany({
      where: { userId: viewerId, lastSeenAt: { not: null }, card: { setId: { in: setIds }, ...cardsForMe(viewerId) } },
      select: { lastSeenAt: true, reps: true, card: { select: { setId: true } } },
    }),
  ])
  const out = new Map<string, Tally>(counts.map((c) => [c.setId, { cards: c._count._all, tried: 0, got: 0 }]))
  for (const p of progress) {
    const t = out.get(p.card.setId)
    if (!t) continue
    t.tried++
    if (lastResult(p) === 'got') t.got++
  }
  return out
}

const ZERO: Tally = { cards: 0, tried: 0, got: 0 }

function sum(rows: readonly Tally[]): Tally {
  return rows.reduce((a, b) => ({ cards: a.cards + b.cards, tried: a.tried + b.tried, got: a.got + b.got }), ZERO)
}

export async function loadCourses(viewerId: string): Promise<CourseSummary[]> {
  const { prisma } = await import('@/lib/db')
  const readable = readableSetWhere(viewerId)
  const courses = await prisma.course.findMany({
    where: { lessons: { some: { set: readable } } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, title: true, description: true, userId: true, lessons: { where: { set: readable, ...lessonsForMe(viewerId) }, select: { setId: true } } },
  })
  const bySet = await tallies(viewerId, courses.flatMap((c) => c.lessons.map((l) => l.setId)))
  return courses.map((c) => {
    const rows = c.lessons.map((l) => bySet.get(l.setId) ?? ZERO).filter((t) => t.cards > 0)
    return { id: c.id, title: c.title, description: c.description, isOwner: c.userId === viewerId, lessons: rows.length, ...sum(rows) }
  })
}

export async function loadCourse(viewerId: string, courseId: string): Promise<CourseDetail | null> {
  const { prisma } = await import('@/lib/db')
  const readable = readableSetWhere(viewerId)
  const course = await prisma.course.findFirst({
    where: { id: courseId, lessons: { some: { set: readable } } },
    include: { lessons: { where: { set: readable }, orderBy: { position: 'asc' }, include: { set: { select: { visibility: true } }, leftOutBy: { where: { userId: viewerId }, select: { userId: true } } } } },
  })
  if (!course) return null
  const setIds = course.lessons.map((l) => l.setId)
  const [bySet, sections, reads, reviewed] = await Promise.all([
    tallies(viewerId, setIds),
    prisma.lessonSection.groupBy({ by: ['setId'], where: { setId: { in: setIds } }, _count: { _all: true } }),
    prisma.lessonSection.groupBy({ by: ['setId'], where: { setId: { in: setIds }, reads: { some: { userId: viewerId } } }, _count: { _all: true } }),
    prisma.cardSource.count({ where: { courseId, archivedAt: null, reviewedAt: { not: null }, card: { setId: { in: setIds } } } }),
  ])

  const countBySet = (rows: { setId: string; _count: { _all: number } }[]) => new Map(rows.map((r) => [r.setId, r._count._all]))
  const sectionsBySet = countBySet(sections)
  const readsBySet = countBySet(reads)

  const modules: CourseModule[] = []
  for (const l of course.lessons) {
    const tally = bySet.get(l.setId)
    // Nothing to study: no cards left, and nothing to read.
    if (!tally && !sectionsBySet.has(l.setId)) continue
    let m = modules.find((x) => x.key === l.moduleKey)
    if (!m) modules.push((m = { key: l.moduleKey, title: l.moduleTitle, summary: l.moduleSummary, lessons: [] }))
    m.lessons.push({
      id: l.id, setId: l.setId, title: l.title, keyIdeas: l.keyIdeas, leftOut: l.leftOutBy.length > 0,
      sections: sectionsBySet.get(l.setId) ?? 0, sectionsRead: readsBySet.get(l.setId) ?? 0,
      ...(tally ?? ZERO),
    })
  }
  const visibilities = new Set(course.lessons.map((l) => l.set.visibility))
  const notes = BankNoteSchema.array().safeParse(course.notes ?? [])
  return {
    id: course.id,
    title: course.title,
    description: course.description,
    isOwner: course.userId === viewerId,
    visibility: visibilities.size === 1 ? [...visibilities][0] : null,
    modules,
    notes: notes.success ? notes.data : [],
    reviewed,
    ...sum(modules.flatMap((m) => m.lessons).filter((l) => !l.leftOut)),
  }
}

/** Everything a problem needs, for cards the caller has already scoped. */
export async function loadProblems(viewerId: string | null, where: Record<string, unknown>): Promise<Problem[]> {
  const { prisma } = await import('@/lib/db')
  const cards = await prisma.card.findMany({
    where,
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      id: true, setId: true, term: true, definition: true, source: true,
      contentBlocks: { where: { assetId: { not: null } }, orderBy: { position: 'asc' }, select: { side: true, type: true, assetId: true, text: true } },
      progress: { where: { userId: viewerId ?? '' }, select: { lastSeenAt: true, reps: true } },
      responses: { where: { userId: viewerId ?? '' }, select: { body: true } },
      learnerCard: { select: { userId: true } },
    },
  })
  const parents = await loadParents(cards.map((c) => c.source).filter((s) => s !== null))
  return cards.map((c) => ({
    cardId: c.id,
    setId: c.setId,
    question: c.term,
    answer: stripGuideLabel(c.definition),
    media: c.contentBlocks.flatMap((b) =>
      b.type === 'image' || b.type === 'video' || b.type === 'file'
        ? [{ side: b.side === 'term' ? ('term' as const) : ('definition' as const), type: b.type, assetId: b.assetId!, text: b.text ?? undefined }]
        : [],
    ),
    labels: c.source && {
      externalId: c.source.externalId,
      parentExternalId: c.source.parentExternalId,
      topic: c.source.topic,
      difficulty: c.source.difficulty,
      questionType: c.source.questionType,
      core: c.source.core,
      answerKind: c.source.answerKind,
      reviewed: c.source.reviewedAt !== null,
    },
    parentQuestion: c.source ? parents(c.source) : null,
    askedAt: askedAt((c.source?.refs ?? []) as unknown as BankRef[]),
    otherWordings: c.source?.variants ?? [],
    last: lastResult(c.progress[0]),
    response: c.responses[0]?.body ?? '',
    mine: viewerId !== null && c.learnerCard?.userId === viewerId,
  }))
}

type SourceRef = { courseId: string; parentExternalId: string | null }

/** Main-question text for sub-questions. Same course only, and only if that
 *  question is still in it — a retired one leaves its parts standing alone. */
async function loadParents(sources: SourceRef[]): Promise<(s: SourceRef) => string | null> {
  const wanted = sources.filter((s) => s.parentExternalId !== null)
  if (wanted.length === 0) return () => null
  const { prisma } = await import('@/lib/db')
  const rows = await prisma.cardSource.findMany({
    where: {
      courseId: { in: [...new Set(wanted.map((s) => s.courseId))] },
      externalId: { in: [...new Set(wanted.map((s) => s.parentExternalId!))] },
      archivedAt: null,
    },
    select: { courseId: true, externalId: true, card: { select: { term: true } } },
  })
  const byKey = new Map(rows.map((r) => [`${r.courseId} ${r.externalId}`, r.card.term]))
  return (s) => (s.parentExternalId ? byKey.get(`${s.courseId} ${s.parentExternalId}`) ?? null : null)
}

/** cardId -> main question, for the ordinary set pages. */
export async function loadParentQuestions(setId: string): Promise<Record<string, string>> {
  const { prisma } = await import('@/lib/db')
  const subs = await prisma.cardSource.findMany({
    where: { parentExternalId: { not: null }, card: { setId } },
    select: { cardId: true, courseId: true, parentExternalId: true },
  })
  const parents = await loadParents(subs)
  return Object.fromEntries(subs.flatMap((s) => { const t = parents(s); return t ? [[s.cardId, t]] : [] }))
}

export interface LessonLink { setId: string; title: string }

export interface LessonNav {
  courseId: string
  courseTitle: string
  moduleTitle: string
  title: string
  keyIdeas: string[]
  prev: LessonLink | null
  next: LessonLink | null
}

/** Where a set sits in its course, or null when it is not a lesson. The caller
 *  has already checked that this viewer can read the set. */
export async function loadLessonNav(viewerId: string | null, setId: string): Promise<LessonNav | null> {
  const { prisma } = await import('@/lib/db')
  const l = await prisma.courseLesson.findUnique({ where: { setId }, include: { course: { select: { id: true, title: true } } } })
  if (!l) return null
  const beside = (dir: 'next' | 'prev') =>
    prisma.courseLesson.findFirst({
      where: {
        courseId: l.courseId,
        position: dir === 'next' ? { gt: l.position } : { lt: l.position },
        set: { AND: [readableSetWhere(viewerId), { cards: { some: {} } }] },
        ...lessonsForMe(viewerId),
      },
      orderBy: { position: dir === 'next' ? 'asc' : 'desc' },
      select: { setId: true, title: true },
    })
  const [prev, next] = await Promise.all([beside('prev'), beside('next')])
  return { courseId: l.course.id, courseTitle: l.course.title, moduleTitle: l.moduleTitle, title: l.title, keyIdeas: l.keyIdeas, prev, next }
}

export interface ProblemSetPage {
  set: { id: string; title: string; description: string | null }
  isOwner: boolean
  /** The set's cards this learner has kept, then the ones they added. */
  problems: Problem[]
  leftOut: { cardId: string; question: string }[]
  sections: number
  note: string
  lesson: LessonNav | null
}

export async function loadProblemSet(viewerId: string | null, setId: string): Promise<ProblemSetPage | null> {
  const { prisma } = await import('@/lib/db')
  const set = await prisma.set.findFirst({
    where: composeSetWhere(viewerId, { id: setId }),
    select: {
      id: true, title: true, description: true, userId: true,
      _count: { select: { lessonSections: true } },
      notes: { where: { userId: viewerId ?? '' }, select: { body: true } },
      cards: { where: { leftOutBy: { some: { userId: viewerId ?? '' } } }, orderBy: { position: 'asc' }, select: { id: true, term: true } },
    },
  })
  if (!set) return null
  const [problems, mine, lesson] = await Promise.all([
    loadProblems(viewerId, { setId, ...cardsForMe(viewerId) }),
    // Both ends checked: the row is theirs and so is the set the card is in.
    viewerId ? loadProblems(viewerId, { learnerCard: { is: { userId: viewerId, besideId: setId } }, set: { userId: viewerId } }) : Promise.resolve([]),
    loadLessonNav(viewerId, setId),
  ])
  return {
    set: { id: set.id, title: set.title, description: set.description },
    isOwner: viewerId !== null && set.userId === viewerId,
    problems: [...problems, ...mine],
    leftOut: set.cards.map((c) => ({ cardId: c.id, question: c.term })),
    sections: set._count.lessonSections,
    note: set.notes[0]?.body ?? '',
    lesson,
  }
}

export interface PracticePage {
  course: { id: string; title: string }
  isOwner: boolean
  matching: number
  problems: Problem[]
  options: Record<'topics' | 'difficulties' | 'types' | 'banks', { value: string; count: number }[]>
}

export async function loadPractice(viewerId: string, courseId: string, filters: PracticeFilters): Promise<PracticePage | null> {
  const { prisma } = await import('@/lib/db')
  const readable = readableSetWhere(viewerId)
  const course = await prisma.course.findFirst({
    where: { id: courseId, lessons: { some: { set: readable } } },
    select: { id: true, title: true, userId: true },
  })
  if (!course) return null
  const sources = await prisma.cardSource.findMany({
    where: { courseId, archivedAt: null, card: { ...cardsForMe(viewerId), set: { AND: [readable, { courseLesson: { is: lessonsForMe(viewerId) } }] } } },
    select: {
      cardId: true, externalId: true, parentExternalId: true, topic: true, difficulty: true, questionType: true, banks: true, core: true,
      card: { select: { progress: { where: { userId: viewerId }, select: { lastSeenAt: true, reps: true } } } },
    },
  })
  const rows: PracticeRow[] = sources.map(({ card, ...s }) => ({ ...s, last: lastResult(card.progress[0]) }))
  const ids = pickPractice(rows, filters)
  const problems = await loadProblems(viewerId, { id: { in: ids } })
  const order = new Map(ids.map((id, i) => [id, i]))
  return {
    course: { id: course.id, title: course.title },
    isOwner: course.userId === viewerId,
    matching: rows.filter((r) => matchesPractice(r, filters)).length,
    problems: problems.sort((a, b) => order.get(a.cardId)! - order.get(b.cardId)!),
    options: {
      topics: facet(rows.map((r) => r.topic)),
      difficulties: facet(rows.map((r) => r.difficulty)),
      types: facet(rows.map((r) => r.questionType)),
      banks: facet(rows.flatMap((r) => r.banks)),
    },
  }
}
