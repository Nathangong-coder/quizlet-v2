'use server'

import { z } from 'zod'
import { auth } from '@/auth'
import { AiGenerationError, generateJson } from '@/lib/ai/generate'
import { LESSON_ASK_PROMPT } from '@/lib/ai/prompts/lesson-ask'
import { prisma } from '@/lib/db'
import { COLORS, makeAnchor, MAX_QUOTE } from '@/lib/lessons/anchor'
import { parseLecture } from '@/lib/lessons/markup'
import { fromRow } from '@/lib/lessons/sections'
import { composeSetWhere } from '@/lib/sets/visibility'
import type { ActionResult } from '@/types/action'

/**
 * A learner's own marks on a lesson. Every action works only on the caller's
 * highlights, and only on a set they can read. Nothing here is study memory.
 */

const SIGN_IN = { success: false as const, error: 'Sign in to do that' }
const GONE = { success: false as const, error: 'That highlight is no longer there' }
const MAX_PER_SET = 500
const MAX_ASKED = 20

async function viewer(): Promise<string | null> {
  return (await auth())?.user?.id ?? null
}
function invalid(error: z.ZodError) {
  return { success: false as const, error: error.issues[0]?.message ?? 'Please check what you wrote' }
}

const AddSchema = z.object({
  // Made by the page, so the mark appears at once and can be asked about
  // without waiting for a reply to learn its name.
  id: z.uuid(),
  sectionId: z.string().min(1),
  start: z.number().int().min(0),
  quote: z.string().min(1).max(MAX_QUOTE, 'That is a lot to highlight. Pick a shorter passage.'),
  color: z.enum(COLORS),
})

export async function addHighlight(input: z.input<typeof AddSchema>): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const parsed = AddSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { id, sectionId, start, quote, color } = parsed.data
  const row = await prisma.lessonSection.findFirst({ where: { id: sectionId, set: composeSetWhere(userId) } })
  if (!row) return { success: false, error: 'Section not found' }
  const section = fromRow(row)
  const { text } = parseLecture(section.body, section)
  // The anchor is cut from our own copy of the text, so what is stored is
  // always something the lesson says.
  const anchor = text.startsWith(quote, start) ? makeAnchor(text, start, start + quote.length) : null
  if (!anchor) return { success: false, error: 'This lesson has changed since you opened it. Reload, then highlight again.' }
  const { setId } = row
  if ((await prisma.highlight.count({ where: { userId, setId } })) >= MAX_PER_SET) return { success: false, error: `You can keep up to ${MAX_PER_SET} highlights in one lesson` }
  await prisma.highlight.create({ data: { id, userId, setId, sectionId, color, ...anchor } })
  return { success: true, data: undefined }
}

const PatchSchema = z.object({
  color: z.enum(COLORS).optional(),
  note: z.string().max(5000, 'That note is too long to save').optional(),
})

export async function updateHighlight(id: string, patch: z.input<typeof PatchSchema>): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const parsed = PatchSchema.safeParse(patch)
  if (!parsed.success) return invalid(parsed.error)
  const { count } = await prisma.highlight.updateMany({ where: { id, userId }, data: parsed.data })
  return count === 0 ? GONE : { success: true, data: undefined }
}

export async function deleteHighlight(id: string): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  await prisma.highlight.deleteMany({ where: { id, userId } })
  return { success: true, data: undefined }
}

const QuestionSchema = z.string().trim().min(1, 'Write your question').max(1000, 'Keep the question under 1,000 characters')

/** Ask the AI about a highlighted passage. The answer is kept with the highlight. */
export async function askAboutHighlight(id: string, question: string): Promise<ActionResult<{ id: string; question: string; answer: string }>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  const parsed = QuestionSchema.safeParse(question)
  if (!parsed.success) return invalid(parsed.error)
  // The set guard as well as the owner: a set made private again stops being
  // explained, though the learner keeps the words they marked.
  const h = await prisma.highlight.findFirst({
    where: { id, userId, set: composeSetWhere(userId) },
    select: { quote: true, section: true, set: { select: { title: true } }, answers: { orderBy: { createdAt: 'asc' }, select: { question: true, answer: true } } },
  })
  if (!h) return GONE
  if (h.answers.length >= MAX_ASKED) return { success: false, error: `You have asked ${MAX_ASKED} questions here. Highlight another passage to ask more.` }
  const section = h.section ? fromRow(h.section) : null
  try {
    // ATTRIBUTION: not kept. The answer is one learner's own reading help, shown as
    // AI-made and never scored, compared or reused, so no later number depends on it.
    const { answer } = await generateJson({
      userId,
      task: 'lesson-ask',
      schema: LESSON_ASK_PROMPT.schema,
      prompt: LESSON_ASK_PROMPT.build({
        lesson: section ? `${h.set.title}: ${section.title}` : h.set.title,
        section: section ? parseLecture(section.body, section).text : null,
        quote: h.quote,
        question: parsed.data,
        earlier: h.answers.slice(-4),
      }),
    })
    const saved = await prisma.highlightAnswer.create({ data: { highlightId: id, question: parsed.data, answer }, select: { id: true, question: true, answer: true } })
    return { success: true, data: saved }
  } catch (error) {
    if (error instanceof AiGenerationError) return { success: false, error: error.detail.title, detail: error.detail }
    console.error('askAboutHighlight error:', error)
    return { success: false, error: 'The question could not be answered. Try again.' }
  }
}

export async function deleteHighlightAnswer(id: string): Promise<ActionResult<void>> {
  const userId = await viewer()
  if (!userId) return SIGN_IN
  await prisma.highlightAnswer.deleteMany({ where: { id, highlight: { userId } } })
  return { success: true, data: undefined }
}
