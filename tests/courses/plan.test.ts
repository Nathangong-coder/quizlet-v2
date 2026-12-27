import { describe, expect, it } from 'vitest'
import { BankFileSchema, BankQuestionSchema, GUIDE_LABEL, NO_ANSWER_TEXT, answerText, stripGuideLabel, type BankQuestion } from '@/lib/courses/bank'
import { CurriculumSchema, planLessons, type Curriculum } from '@/lib/courses/curriculum'
import { planImport, sourceFields, textHash, type ExistingCard } from '@/lib/courses/plan'

// Synthetic questions only. The real bank is private and this repo is public.
const q = (id: string, over: Partial<BankQuestion> = {}): BankQuestion =>
  BankQuestionSchema.parse({ id, q: `Question ${id}?`, answer: `Answer ${id}`, category: 'Made up', topic: 'Birds', difficulty: 'Medium', type: 'Concept', ...over })

const curriculum = (lessons: Record<string, string[]>): Curriculum =>
  CurriculumSchema.parse({
    key: 'c', title: 'Course', description: '',
    modules: [{ key: 'm', title: 'Module', subject: 'accounting', summary: '', lessons: Object.entries(lessons).map(([key, questions]) => ({ key, title: key, keyIdeas: [], questions })) }],
  })

describe('planLessons', () => {
  it('orders by difficulty, core first within one, and puts sub-questions after their main', () => {
    const [l] = planLessons(curriculum({ a: ['h', 'e1', 'e2'] }), [
      q('h', { difficulty: 'Hard' }), q('e1', { difficulty: 'Easy' }), q('e2', { difficulty: 'Easy', core: true }),
      q('e2.1', { parent: 'e2', difficulty: 'Hard' }),
    ])
    expect(l.questions.map((x) => x.id)).toEqual(['e2', 'e2.1', 'e1', 'h'])
  })

  it('places every question exactly once, including ones the outline has never seen', () => {
    const questions = [q('a1'), q('new'), q('new.1', { parent: 'new' }), q('orphan', { parent: 'gone', topic: 'Fish' })]
    const lessons = planLessons(curriculum({ a: ['a1'], empty: ['gone'] }), questions)
    expect(lessons.flatMap((l) => l.questions.map((x) => x.id)).sort()).toEqual(['a1', 'new', 'new.1', 'orphan'])
    expect(lessons.map((l) => l.title)).toEqual(['a', 'More Birds questions', 'More Fish questions'])
    expect(lessons.map((l) => l.position)).toEqual([0, 1, 2])
  })

  it('refuses a parent cycle rather than dropping the questions', () => {
    expect(() => planLessons(curriculum({ a: ['x'] }), [q('x'), q('y', { parent: 'z' }), q('z', { parent: 'y' })])).toThrow(/y, z/)
  })
})

describe('answerText', () => {
  it('labels a guide wherever the text goes, and flags a missing answer', () => {
    expect(answerText({ answer: 'one\ntwo', answerKind: 'guide' })).toBe(`${GUIDE_LABEL}:\none\ntwo`)
    expect(stripGuideLabel(answerText({ answer: 'one', answerKind: 'guide' }))).toBe('one')
    expect(answerText({ answer: null, answerKind: 'answer' })).toBe(NO_ANSWER_TEXT)
    expect(answerText({ answer: '  ', answerKind: 'guide' })).toBe(NO_ANSWER_TEXT)
  })

  it('rejects a bank with a repeated id', () => {
    expect(BankFileSchema.safeParse({ questions: [q('a'), q('a')] }).success).toBe(false)
  })
})

describe('planImport', () => {
  const outline = curriculum({ a: ['1', '2'], b: ['3'] })
  const sets = new Map([['a', 'set-a'], ['b', 'set-b']])
  const card = (x: BankQuestion, over: Partial<ExistingCard> = {}): ExistingCard => ({
    cardId: `card-${x.id}`, setId: x.id === '3' ? 'set-b' : 'set-a', term: x.q, definition: answerText(x),
    termHash: textHash(x.q), answerHash: textHash(answerText(x)), labelsEdited: false, reviewed: false, archived: false,
    source: sourceFields(x), ...over,
  })
  const plan = (questions: BankQuestion[], existing: ExistingCard[], archiveMissing = true) =>
    planImport({ lessons: planLessons(outline, questions), existing, setIdByLesson: sets, archiveMissing })
  const base = [q('1'), q('2'), q('3')]

  it('creates everything the first time and nothing the second', () => {
    expect(plan(base, []).creates).toHaveLength(3)
    expect(plan(base, base.map((x) => card(x)))).toEqual({ creates: [], changes: [], archive: [], unchanged: 3 })
  })

  it('is not fooled by jsonb returning an object with its keys reordered', () => {
    const x = q('1', { refs: [{ source: 'S', bank: 'B' }] })
    const stored = card(x)
    stored.source = { ...stored.source, refs: [{ bank: 'B', source: 'S' }] }
    expect(plan([x, base[1], base[2]], [stored, card(base[1]), card(base[2])]).unchanged).toBe(3)
  })

  it('follows new wording and a new draft on an untouched card', () => {
    const { changes } = plan([q('1', { q: 'Reworded?', answer: 'Better' }), base[1], base[2]], base.map((x) => card(x)))
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ cardId: 'card-1', term: 'Reworded?', definition: 'Better', keptAnswer: false, move: false })
  })

  it('keeps an answer the owner edited or approved, and says so', () => {
    for (const over of [{ definition: 'Mine' }, { reviewed: true }]) {
      const { changes } = plan([q('1', { answer: 'Better' }), base[1], base[2]], [card(base[0], over), card(base[1]), card(base[2])])
      expect(changes[0].definition).toBeUndefined()
      expect(changes[0].keptAnswer).toBe(true)
    }
  })

  it('does not touch an edited card when the bank has not changed', () => {
    expect(plan(base, [card(base[0], { term: 'My wording', definition: 'Mine' }), card(base[1]), card(base[2])]).unchanged).toBe(3)
  })

  it("keeps the owner's difficulty but still takes the bank's other labels", () => {
    const mine = card(base[0], { labelsEdited: true })
    mine.source = { ...mine.source, difficulty: 'Hard', questionType: 'Judgment' }
    expect(plan(base, [mine, card(base[1]), card(base[2])]).unchanged).toBe(3)
    const { changes } = plan([q('1', { core: true }), base[1], base[2]], [mine, card(base[1]), card(base[2])])
    expect(changes[0].source).toMatchObject({ difficulty: 'Hard', questionType: 'Judgment', core: true })
  })

  it('retires a missing question, only once, and brings it back', () => {
    expect(plan([base[0], base[1]], base.map((x) => card(x))).archive).toEqual([{ cardId: 'card-3', externalId: '3' }])
    const retired = card(base[2], { archived: true, setId: 'archive' })
    expect(plan([base[0], base[1]], [card(base[0]), card(base[1]), retired]).archive).toEqual([])
    expect(plan(base, [card(base[0]), card(base[1]), retired]).changes[0]).toMatchObject({ cardId: 'card-3', restore: true, move: true })
  })

  it('retires nothing on a partial import', () => {
    expect(plan([base[0]], base.map((x) => card(x)), false).archive).toEqual([])
  })

  it('moves a card whose lesson changed', () => {
    const { changes } = plan(base, [card(base[0], { setId: 'set-b' }), card(base[1]), card(base[2])])
    expect(changes).toEqual([expect.objectContaining({ cardId: 'card-1', move: true, lessonKey: 'a' })])
  })

  it('never merges two questions on their text', () => {
    const same = [q('1', { q: 'Same?' }), q('2', { q: 'Same?' })]
    expect(plan(same, []).creates.map((c) => c.externalId)).toEqual(['1', '2'])
  })
})
