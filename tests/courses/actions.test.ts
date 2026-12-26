import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GUIDE_LABEL } from '@/lib/courses/bank'

const h = vi.hoisted(() => {
  const db = {
    card: { findFirst: vi.fn(), update: vi.fn() },
    cardSource: { update: vi.fn() },
    cardResponse: { upsert: vi.fn(), deleteMany: vi.fn() },
    cardContentBlock: { findMany: vi.fn(async () => [{ id: 'b1' }, { id: 'b2' }]), update: vi.fn(), deleteMany: vi.fn() },
    set: { updateMany: vi.fn(async () => ({ count: 3 })) },
    $transaction: vi.fn(),
  }
  return { db, user: { id: 'me' } as { id: string } | null }
})
vi.mock('@/lib/db', () => ({ prisma: h.db }))
vi.mock('@/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { editImportedCard, saveCardResponse, setCourseVisibility } from '@/actions/courses'

beforeEach(() => {
  vi.clearAllMocks()
  h.user = { id: 'me' }
  h.db.$transaction.mockImplementation(async (fn: (tx: typeof h.db) => unknown) => fn(h.db))
})

describe('editImportedCard', () => {
  const stored = (answerKind = 'answer') => ({ setId: 's', definition: 'Old', source: { answerKind, difficulty: 'Easy', questionType: 'Concept', courseId: 'c' } })

  it('looks the card up as the owner, and writes nothing when that finds none', async () => {
    h.db.card.findFirst.mockResolvedValue(null)
    expect(await editImportedCard({ cardId: 'x', answer: 'Hi' })).toEqual({ success: false, error: 'Card not found' })
    expect(h.db.card.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'x', set: { userId: 'me' } })
    expect(h.db.$transaction).not.toHaveBeenCalled()
  })

  it('keeps the label on a guide, and updates the text block the pages read', async () => {
    h.db.card.findFirst.mockResolvedValue(stored('guide'))
    expect((await editImportedCard({ cardId: 'x', answer: ' Two points ' })).success).toBe(true)
    const text = `${GUIDE_LABEL}:\nTwo points`
    expect(h.db.card.update.mock.calls[0][0].data).toMatchObject({ definition: text, klpStatus: 'pending' })
    expect(h.db.cardContentBlock.update.mock.calls[0][0].data.text).toBe(text)
  })

  it('stamps labelsEditedAt only when a label really changed', async () => {
    h.db.card.findFirst.mockResolvedValue(stored())
    await editImportedCard({ cardId: 'x', difficulty: 'Easy', questionType: 'Concept', reviewed: true })
    expect(h.db.cardSource.update.mock.calls[0][0].data).toEqual({ reviewedAt: expect.any(Date) })
    await editImportedCard({ cardId: 'x', difficulty: 'Hard' })
    expect(h.db.cardSource.update.mock.calls[1][0].data).toMatchObject({ difficulty: 'Hard', labelsEditedAt: expect.any(Date) })
  })
})

describe('saveCardResponse', () => {
  it('needs a session and a card this person can read', async () => {
    h.db.card.findFirst.mockResolvedValue(null)
    expect((await saveCardResponse({ cardId: 'x', body: 'mine' })).success).toBe(false)
    expect(JSON.stringify(h.db.card.findFirst.mock.calls[0][0].where)).toContain('visibility')
    h.user = null
    expect((await saveCardResponse({ cardId: 'x', body: 'mine' })).success).toBe(false)
    expect(h.db.cardResponse.upsert).not.toHaveBeenCalled()
  })

  it('writes under the caller, and clears on blank', async () => {
    h.db.card.findFirst.mockResolvedValue({ id: 'x' })
    await saveCardResponse({ cardId: 'x', body: 'mine' })
    expect(h.db.cardResponse.upsert.mock.calls[0][0].create).toEqual({ userId: 'me', cardId: 'x', body: 'mine' })
    await saveCardResponse({ cardId: 'x', body: '  ' })
    expect(h.db.cardResponse.deleteMany).toHaveBeenCalledWith({ where: { userId: 'me', cardId: 'x' } })
  })
})

describe('setCourseVisibility', () => {
  it('cannot put a course on the open web', async () => {
    for (const v of ['public', 'link', 'x']) expect((await setCourseVisibility('c', v as never)).success).toBe(false)
    expect(h.db.set.updateMany).not.toHaveBeenCalled()
  })

  it("changes only the caller's sets", async () => {
    expect((await setCourseVisibility('c', 'members')).success).toBe(true)
    expect(h.db.set.updateMany.mock.calls[0]).toMatchObject([{ where: { userId: 'me' }, data: { visibility: 'members' } }])
  })
})
