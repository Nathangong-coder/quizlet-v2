import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const fn = () => vi.fn()
  const db = {
    set: { findFirst: fn(), create: fn() },
    card: { findFirst: fn(), create: fn(), aggregate: fn() },
    lessonSection: { findFirst: fn(), findMany: fn(), deleteMany: fn(), update: fn(), createMany: fn() },
    sectionRead: { createMany: fn() },
    studyNote: { createMany: fn(), updateMany: fn(), deleteMany: fn(), findUnique: fn() },
    learnerCard: { findFirst: fn(), create: fn() },
    cardLeftOut: { createMany: fn(), deleteMany: fn() },
    courseLesson: { findMany: fn() },
    lessonLeftOut: { deleteMany: fn(), createMany: fn() },
    $transaction: fn(),
  }
  return { db, user: { id: 'me' } as { id: string } | null }
})
vi.mock('@/lib/db', () => ({ prisma: h.db }))
vi.mock('@/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { addLearnerCard, chooseLessons, markSectionRead, saveLesson, saveSetNote, setCardLeftOut } from '@/actions/lessons'

const section = { title: 'T', body: 'B' }
beforeEach(() => {
  vi.resetAllMocks()
  h.user = { id: 'me' }
  h.db.$transaction.mockImplementation(async (x: unknown) => (typeof x === 'function' ? x(h.db) : Promise.all(x as unknown[])))
})

it('does nothing for a signed-out visitor', async () => {
  h.user = null
  const all = await Promise.all([saveLesson('s', [section]), markSectionRead('x'), saveSetNote('s', 'a', ''), addLearnerCard({ setId: 's', question: 'q', answer: 'a' }), setCardLeftOut('c', true), chooseLessons('c', [])])
  expect(all.every((r) => !r.success)).toBe(true)
  expect(h.db.$transaction).not.toHaveBeenCalled()
})

it('does nothing beside a set this person cannot read', async () => {
  h.db.courseLesson.findMany.mockResolvedValue([])
  const all = await Promise.all([markSectionRead('x'), saveSetNote('s', 'a', ''), addLearnerCard({ setId: 's', question: 'q', answer: 'a' }), setCardLeftOut('c', true), chooseLessons('c', [])])
  expect(all.every((r) => !r.success)).toBe(true)
  for (const m of [h.db.sectionRead.createMany, h.db.studyNote.createMany, h.db.card.create, h.db.cardLeftOut.createMany, h.db.lessonLeftOut.createMany]) expect(m).not.toHaveBeenCalled()
})

describe('saveLesson', () => {
  it('is for the owner', async () => {
    expect((await saveLesson('s', [section])).success).toBe(false)
    expect(h.db.set.findFirst.mock.calls[0][0].where).toEqual({ id: 's', userId: 'me' })
  })

  it('keeps ids that belong to the set, and creates the rest', async () => {
    h.db.set.findFirst.mockResolvedValue({ id: 's' })
    h.db.lessonSection.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }])
    await saveLesson('s', [{ ...section, id: 'b' }, { ...section, id: 'someone-elses' }, { ...section, id: 'b' }])
    expect(h.db.lessonSection.deleteMany.mock.calls[0][0].where).toEqual({ setId: 's', id: { notIn: ['b'] } })
    expect(h.db.lessonSection.update).toHaveBeenCalledTimes(1)
    expect(h.db.lessonSection.createMany.mock.calls[0][0].data.map((d: { position: number }) => d.position)).toEqual([1, 2])
  })
})

describe('saveSetNote', () => {
  beforeEach(() => h.db.set.findFirst.mockResolvedValue({ title: 'Lesson' }))

  it('overwrites only the text this page last saw', async () => {
    h.db.studyNote.updateMany.mockResolvedValue({ count: 0 })
    h.db.studyNote.findUnique.mockResolvedValue({ body: 'newer, from another tab' })
    expect(await saveSetNote('s', 'mine', 'old')).toMatchObject({ success: false, error: expect.stringContaining('changed somewhere else') })
    expect(h.db.studyNote.updateMany.mock.calls[0][0].where).toEqual({ userId: 'me', setId: 's', body: 'old' })
  })

  it('takes a repeat of a save that already landed as saved', async () => {
    h.db.studyNote.createMany.mockResolvedValue({ count: 0 })
    h.db.studyNote.findUnique.mockResolvedValue({ body: 'mine' })
    expect((await saveSetNote('s', 'mine', '')).success).toBe(true)
  })
})

describe('addLearnerCard', () => {
  it('never writes into the set it was added beside', async () => {
    h.db.set.findFirst.mockResolvedValue({ title: 'Shared', subject: null, courseLesson: { courseId: 'c', course: { title: 'Course' } } })
    h.db.learnerCard.findFirst.mockResolvedValue(null)
    h.db.set.create.mockResolvedValue({ id: 'mine' })
    h.db.card.aggregate.mockResolvedValue({ _max: { position: null } })
    h.db.card.create.mockResolvedValue({ id: 'new' })
    expect(await addLearnerCard({ setId: 'shared', question: ' q ', answer: 'a' })).toEqual({ success: true, data: { ownSetId: 'mine' } })
    expect(h.db.set.create.mock.calls[0][0].data).toMatchObject({ userId: 'me', visibility: 'private', title: 'My cards: Course' })
    expect(h.db.card.create.mock.calls[0][0].data).toEqual({ setId: 'mine', term: 'q', definition: 'a', position: 0 })
    expect(h.db.learnerCard.create.mock.calls[0][0].data).toEqual({ cardId: 'new', userId: 'me', besideId: 'shared' })
    expect(h.db.learnerCard.findFirst.mock.calls[0][0].where).toMatchObject({ userId: 'me', card: { set: { userId: 'me' } } })
  })
})

describe('chooseLessons', () => {
  it('ignores ids outside the course, and keeps at least one lesson', async () => {
    h.db.courseLesson.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }])
    await chooseLessons('c', ['a', 'other'])
    expect(h.db.lessonLeftOut.createMany.mock.calls[0][0].data).toEqual([{ userId: 'me', lessonId: 'a' }])
    expect((await chooseLessons('c', ['a', 'b'])).success).toBe(false)
  })
})
