'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { answerText, DIFFICULTIES } from '@/lib/courses/bank'
import { rewriteCardSide } from '@/lib/courses/card-text'
import { composeSetWhere } from '@/lib/sets/visibility'
import type { ActionResult } from '@/types/action'

const ResponseSchema = z.object({ cardId: z.string().min(1), body: z.string().max(20_000, 'That is too long to save') })

/** Save the learner's own written answer. Anyone who can read the card may
 *  write one; only they ever see it. Blank clears it. */
export async function saveCardResponse(input: z.input<typeof ResponseSchema>): Promise<ActionResult<void>> {
  const session = await auth()
  if (!session?.user?.id) return { success: false, error: 'Sign in to save your answer' }
  const userId = session.user.id
  const parsed = ResponseSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
  const { cardId, body } = parsed.data

  const card = await prisma.card.findFirst({ where: { id: cardId, set: composeSetWhere(userId) }, select: { id: true } })
  if (!card) return { success: false, error: 'Card not found' }
  if (body.trim() === '') {
    await prisma.cardResponse.deleteMany({ where: { userId, cardId } })
  } else {
    await prisma.cardResponse.upsert({ where: { userId_cardId: { userId, cardId } }, create: { userId, cardId, body }, update: { body } })
  }
  return { success: true, data: undefined }
}

const EditSchema = z.object({
  cardId: z.string().min(1),
  answer: z.string().trim().min(1, 'The answer cannot be empty').max(10_000, 'That answer is too long').optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  questionType: z.string().trim().min(1).max(60).optional(),
  reviewed: z.boolean().optional(),
})

/**
 * The owner's corrections to an imported card. Each one also tells the next
 * import what it may not overwrite: a changed answer no longer matches its
 * stored hash, a changed label stamps `labelsEditedAt`, and an approved answer
 * carries `reviewedAt`. See planImport.
 */
export async function editImportedCard(input: z.input<typeof EditSchema>): Promise<ActionResult<void>> {
  const session = await auth()
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' }
  const parsed = EditSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
  const { cardId, answer, difficulty, questionType, reviewed } = parsed.data

  const card = await prisma.card.findFirst({
    where: { id: cardId, set: { userId: session.user.id }, source: { isNot: null } },
    select: { setId: true, definition: true, source: { select: { answerKind: true, difficulty: true, questionType: true, courseId: true } } },
  })
  if (!card?.source) return { success: false, error: 'Card not found' }
  const { source } = card

  const definition = answer === undefined ? undefined : answerText({ answer, answerKind: source.answerKind === 'guide' ? 'guide' : 'answer' })
  const relabelled = (difficulty !== undefined && difficulty !== source.difficulty) || (questionType !== undefined && questionType !== source.questionType)
  await prisma.$transaction(async (tx) => {
    if (definition !== undefined && definition !== card.definition) await rewriteCardSide(tx, cardId, 'definition', definition)
    await tx.cardSource.update({
      where: { cardId },
      data: {
        ...(relabelled ? { difficulty, questionType, labelsEditedAt: new Date() } : {}),
        ...(reviewed !== undefined ? { reviewedAt: reviewed ? new Date() : null } : {}),
      },
    })
  })
  revalidatePath(`/sets/${card.setId}`)
  revalidatePath(`/courses/${source.courseId}`)
  return { success: true, data: undefined }
}

/** Open or close every lesson at once. Deliberately only these two: a question
 *  bank must not be put on the open web by one click. */
export async function setCourseVisibility(courseId: string, visibility: 'private' | 'members'): Promise<ActionResult<void>> {
  const session = await auth()
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' }
  if (visibility !== 'private' && visibility !== 'members') return { success: false, error: 'Unrecognised visibility setting' }
  const { count } = await prisma.set.updateMany({
    where: { userId: session.user.id, courseLesson: { is: { courseId, course: { userId: session.user.id } } } },
    data: { visibility },
  })
  if (count === 0) return { success: false, error: 'Course not found' }
  // Each lesson's deck is read by the same people as the lesson.
  await prisma.set.updateMany({
    where: { userId: session.user.id, deckOf: { is: { courseLesson: { is: { courseId } } } } },
    data: { visibility },
  })
  revalidatePath('/courses')
  revalidatePath(`/courses/${courseId}`)
  return { success: true, data: undefined }
}
