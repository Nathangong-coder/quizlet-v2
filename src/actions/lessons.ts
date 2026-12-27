'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { auth } from '@/auth'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { MAX_SECTIONS, SectionSchema } from '@/lib/lessons/sections'
import { writeSections } from '@/lib/lessons/write'
import { composeSetWhere, readableSetWhere } from '@/lib/sets/visibility'
import type { ActionResult } from '@/types/action'

const SIGN_IN = { success: false as const, error: 'Sign in to do that' }

async function viewer(): Promise<string | null> {
  return (await auth())?.user?.id ?? null
}

function invalid(error: z.ZodError) {
  return { success: false as const, error: error.issues[0]?.message ?? 'Please check the form' }
}

const LessonSchema = z.array(SectionSchema.and(z.object({ id: z.string().optional() }))).max(MAX_SECTIONS, `A lesson can have up to ${MAX_SECTIONS} sections`)

/** The owner writes or edits the set's lesson. */
export async function saveLesson(setId: string, sections: z.input<typeof LessonSchema>): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const parsed = LessonSchema.safeParse(sections)
  if (!parsed.success) return invalid(parsed.error)
  const set = await prisma.set.findFirst({ where: { id: setId, userId }, select: { id: true } })
  if (!set) return { success: false, error: 'Set not found' }
  await prisma.$transaction((tx) => writeSections(tx, setId, parsed.data), { timeout: 20_000 })
  revalidatePath(`/sets/${setId}`)
  return { success: true, data: undefined }
}

/** Reading is recorded as progress through the lesson, never as study memory. */
export async function markSectionRead(sectionId: string): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const section = await prisma.lessonSection.findFirst({ where: { id: sectionId, set: composeSetWhere(userId) }, select: { id: true } })
  if (!section) return { success: false, error: 'Section not found' }
  await prisma.sectionRead.createMany({ data: [{ userId, sectionId }], skipDuplicates: true })
  return { success: true, data: undefined }
}

const NoteSchema = z.string().max(50_000, 'That note is too long to save')

/**
 * The learner's notes beside a set: one per set, theirs alone, and an ordinary
 * study note, so it is on /notes too. Blank removes it.
 *
 * `base` is the text this page last knew to be saved. The write happens only if
 * that is still what is stored: these notes autosave, so without the check a
 * page left open in another tab would silently put old text over new.
 */
export async function saveSetNote(setId: string, body: string, base: string): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const parsed = z.object({ body: NoteSchema, base: z.string() }).safeParse({ body, base })
  if (!parsed.success) return invalid(parsed.error)
  const set = await prisma.set.findFirst({ where: composeSetWhere(userId, { id: setId }), select: { title: true } })
  if (!set) return { success: false, error: 'Set not found' }

  const here = { userId, setId }
  const blank = parsed.data.body.trim() === ''
  let written: number
  if (parsed.data.base.trim() === '') {
    // No `originalBody`: it keeps a finished first draft, and an autosaved
    // note's first save is half a sentence.
    written = blank ? 1 : (await prisma.studyNote.createMany({ data: [{ ...here, title: set.title.slice(0, 160), body: parsed.data.body }], skipDuplicates: true })).count
  } else if (blank) {
    written = (await prisma.studyNote.deleteMany({ where: { ...here, body: parsed.data.base } })).count
  } else {
    // As in updateStudyNote: an edit makes the old analysis stale.
    written = (await prisma.studyNote.updateMany({ where: { ...here, body: parsed.data.base }, data: { body: parsed.data.body, analysis: Prisma.DbNull, analyzedAt: null } })).count
  }
  if (written === 0) {
    // A retry of a save whose reply was lost finds its own text already there.
    const now = await prisma.studyNote.findUnique({ where: { userId_setId: here }, select: { body: true } })
    if ((now?.body ?? '') !== (blank ? '' : parsed.data.body)) return { success: false, error: 'These notes were changed somewhere else. Copy what you just wrote, then reload.' }
  }
  revalidatePath('/notes')
  return { success: true, data: undefined }
}

const CardSchema = z.object({
  setId: z.string().min(1),
  question: z.string().trim().min(1, 'Write the question').max(5000),
  answer: z.string().trim().min(1, 'Write the answer').max(10_000),
})

/**
 * Add your own card beside a set. It goes into a private set of yours ("My
 * cards: ..."), one per course, so nobody else sees it and it can be studied
 * like any other card.
 */
export async function addLearnerCard(input: z.input<typeof CardSchema>): Promise<ActionResult<{ ownSetId: string }>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const parsed = CardSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { setId, question, answer } = parsed.data
  const beside = await prisma.set.findFirst({
    where: composeSetWhere(userId, { id: setId }),
    select: { title: true, subject: true, courseLesson: { select: { courseId: true, course: { select: { title: true } } } } },
  })
  if (!beside) return { success: false, error: 'Set not found' }
  const courseId = beside.courseLesson?.courseId

  const ownSetId = await prisma.$transaction(async (tx) => {
    // `card.set.userId` as well as `userId`: the target of a write is always
    // checked for ownership, even when the row that names it is ours.
    const earlier = await tx.learnerCard.findFirst({
      where: { userId, card: { set: { userId } }, ...(courseId ? { beside: { courseLesson: { courseId } } } : { besideId: setId }) },
      orderBy: { createdAt: 'asc' },
      select: { card: { select: { setId: true } } },
    })
    const own = earlier?.card.setId ?? (await tx.set.create({
      data: { userId, title: `My cards: ${beside.courseLesson?.course.title ?? beside.title}`, description: 'Cards you added while studying.', subject: beside.subject, visibility: 'private' },
      select: { id: true },
    })).id
    const last = await tx.card.aggregate({ where: { setId: own }, _max: { position: true } })
    const card = await tx.card.create({ data: { setId: own, term: question, definition: answer, position: (last._max.position ?? -1) + 1 }, select: { id: true } })
    await tx.learnerCard.create({ data: { cardId: card.id, userId, besideId: setId } })
    return own
  })
  revalidatePath(`/sets/${setId}`)
  revalidatePath('/sets')
  return { success: true, data: { ownSetId } }
}

/** Take a card out of your own studying, or put it back. */
export async function setCardLeftOut(cardId: string, leftOut: boolean): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const card = await prisma.card.findFirst({ where: { id: cardId, set: composeSetWhere(userId) }, select: { setId: true } })
  if (!card) return { success: false, error: 'Card not found' }
  if (leftOut) await prisma.cardLeftOut.createMany({ data: [{ userId, cardId }], skipDuplicates: true })
  else await prisma.cardLeftOut.deleteMany({ where: { userId, cardId } })
  revalidatePath(`/sets/${card.setId}`)
  return { success: true, data: undefined }
}

/** Which of a course's lessons this learner is NOT studying. Replaces the
 *  whole choice; lessons they cannot read are ignored. */
export async function chooseLessons(courseId: string, leftOutLessonIds: string[]): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const parsed = z.array(z.string()).max(2000).safeParse(leftOutLessonIds)
  if (!parsed.success) return invalid(parsed.error)
  const lessons = await prisma.courseLesson.findMany({ where: { courseId, set: readableSetWhere(userId) }, select: { id: true } })
  if (lessons.length === 0) return { success: false, error: 'Course not found' }
  const out = new Set(parsed.data)
  const rows = lessons.filter((l) => out.has(l.id)).map((l) => ({ userId, lessonId: l.id }))
  if (rows.length === lessons.length) return { success: false, error: 'Keep at least one lesson' }
  await prisma.$transaction([
    prisma.lessonLeftOut.deleteMany({ where: { userId, lesson: { courseId } } }),
    prisma.lessonLeftOut.createMany({ data: rows, skipDuplicates: true }),
  ])
  revalidatePath(`/courses/${courseId}`)
  return { success: true, data: undefined }
}
