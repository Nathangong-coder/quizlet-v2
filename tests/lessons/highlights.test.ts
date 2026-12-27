import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const fn = () => vi.fn()
  return {
    db: { lessonSection: { findFirst: fn() }, highlight: { count: fn(), create: fn(), updateMany: fn(), deleteMany: fn(), findFirst: fn() }, highlightAnswer: { create: fn(), deleteMany: fn() } },
    user: { id: 'me' } as { id: string } | null,
    ai: fn(),
  }
})
vi.mock('@/lib/db', () => ({ prisma: h.db }))
vi.mock('@/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }))
vi.mock('@/lib/ai/generate', () => {
  class AiGenerationError extends Error { detail = { title: 'Add an AI key first' } }
  return { AiGenerationError, generateJson: h.ai }
})

import { addHighlight, askAboutHighlight, deleteHighlight, deleteHighlightAnswer, updateHighlight } from '@/actions/highlights'
import { AiGenerationError } from '@/lib/ai/generate'
import { LESSON_ASK_PROMPT } from '@/lib/ai/prompts/lesson-ask'

const id = '7f1c1f0e-6f0a-4b61-9d0c-0c8f5f6f9a11'
const row = { id: 'sec', setId: 'set', title: 'T', body: 'Cash rises.\n\n**Debt** falls.', example: null, checkQuestion: null, checkAnswer: null }
const add = { id, sectionId: 'sec', start: 12, quote: 'Debt falls.', color: 'green' as const }
beforeEach(() => { vi.resetAllMocks(); h.user = { id: 'me' }; h.db.highlight.count.mockResolvedValue(0) })

it('does nothing for a signed-out visitor', async () => {
  h.user = null
  const all = await Promise.all([addHighlight(add), updateHighlight(id, { note: 'n' }), deleteHighlight(id), askAboutHighlight(id, 'why?'), deleteHighlightAnswer('a')])
  expect(all.every((r) => !r.success)).toBe(true)
  for (const m of [...Object.values(h.db.highlight), ...Object.values(h.db.highlightAnswer)]) expect(m).not.toHaveBeenCalled()
})

describe('addHighlight', () => {
  it('stores the lesson’s own words, across bold text', async () => {
    h.db.lessonSection.findFirst.mockResolvedValue(row)
    expect((await addHighlight(add)).success).toBe(true)
    expect(h.db.highlight.create.mock.calls[0][0].data).toEqual({ id, userId: 'me', setId: 'set', sectionId: 'sec', color: 'green', start: 12, quote: 'Debt falls.', lead: 'Cash rises.\n' })
  })

  it('refuses words the lesson does not say there, and a section this person cannot read', async () => {
    h.db.lessonSection.findFirst.mockResolvedValueOnce(row).mockResolvedValueOnce(null)
    expect(await addHighlight({ ...add, start: 3 })).toMatchObject({ success: false, error: expect.stringContaining('changed') })
    expect((await addHighlight(add)).success).toBe(false)
    expect(h.db.lessonSection.findFirst.mock.calls[0][0].where.set).toBeTruthy()
    expect(h.db.highlight.create).not.toHaveBeenCalled()
  })

  it('refuses a color or id that is not one of ours', async () => {
    expect((await addHighlight({ ...add, color: 'url(x)' as never })).success).toBe(false)
    expect((await addHighlight({ ...add, id: 'x' })).success).toBe(false)
  })
})

it('changes and removes only your own', async () => {
  h.db.highlight.updateMany.mockResolvedValue({ count: 0 })
  expect((await updateHighlight(id, { note: 'n' })).success).toBe(false)
  await deleteHighlight(id)
  await deleteHighlightAnswer('a')
  expect(h.db.highlight.updateMany.mock.calls[0][0]).toEqual({ where: { id, userId: 'me' }, data: { note: 'n' } })
  expect(h.db.highlight.deleteMany.mock.calls[0][0].where).toEqual({ id, userId: 'me' })
  expect(h.db.highlightAnswer.deleteMany.mock.calls[0][0].where).toEqual({ id: 'a', highlight: { userId: 'me' } })
})

describe('askAboutHighlight', () => {
  const mine = { quote: 'Debt falls.', section: row, set: { title: 'Accounting' }, answers: [{ question: 'Earlier?', answer: 'Yes.' }] }

  it('sends the passage, the section and earlier questions, on the asker’s own account, and keeps the answer', async () => {
    h.db.highlight.findFirst.mockResolvedValue(mine)
    h.ai.mockResolvedValue({ answer: 'Because.' })
    h.db.highlightAnswer.create.mockImplementation(async ({ data }) => ({ id: 'a', question: data.question, answer: data.answer }))
    expect(await askAboutHighlight(id, ' Why? ')).toEqual({ success: true, data: { id: 'a', question: 'Why?', answer: 'Because.' } })
    const call = h.ai.mock.calls[0][0]
    expect(call).toMatchObject({ userId: 'me', task: 'lesson-ask' })
    for (const s of ['Accounting: T', 'Cash rises.', 'Debt falls.', 'Q: Earlier?', 'Their question: Why?']) expect(call.prompt).toContain(s)
    expect(h.db.highlight.findFirst.mock.calls[0][0].where).toMatchObject({ id, userId: 'me', set: expect.anything() })
  })

  it('still answers when the passage has left the lesson', async () => {
    h.db.highlight.findFirst.mockResolvedValue({ ...mine, section: null, answers: [] })
    h.ai.mockResolvedValue({ answer: 'A.' })
    h.db.highlightAnswer.create.mockResolvedValue({ id: 'a', question: 'q', answer: 'A.' })
    expect((await askAboutHighlight(id, 'q')).success).toBe(true)
    expect(h.ai.mock.calls[0][0].prompt).not.toContain('The section they are reading')
  })

  it('says why when there is no AI key, stores nothing, and stops at the limit', async () => {
    h.db.highlight.findFirst.mockResolvedValueOnce(mine).mockResolvedValueOnce({ ...mine, answers: Array(20).fill(mine.answers[0]) })
    h.ai.mockRejectedValue(new (AiGenerationError as unknown as new () => Error)())
    expect(await askAboutHighlight(id, 'q')).toMatchObject({ success: false, error: 'Add an AI key first' })
    expect((await askAboutHighlight(id, 'q')).success).toBe(false)
    expect(h.ai).toHaveBeenCalledTimes(1)
    expect(h.db.highlightAnswer.create).not.toHaveBeenCalled()
  })
})

it('the prompt refuses an empty answer', () => {
  expect(LESSON_ASK_PROMPT.schema.safeParse({ answer: ' ' }).success).toBe(false)
})
