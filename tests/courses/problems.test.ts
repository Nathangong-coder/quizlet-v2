import { describe, expect, it } from 'vitest'
import { askedAt, buildSections, matchesPractice, partLetter, pickPractice, readPracticeFilters, type PracticeRow, type Problem } from '@/lib/courses/problems'

const problem = (id: string, difficulty: string | null, parent: string | null = null): Problem => ({
  cardId: id, setId: 's', question: id, answer: '', media: [], parentQuestion: null, askedAt: [], otherWordings: [], last: null, response: '',
  labels: difficulty === null ? null : { externalId: id, parentExternalId: parent, topic: 't', difficulty, questionType: 'Concept', core: false, answerKind: 'answer', reviewed: false },
})
const layout = (ps: Problem[]) => buildSections(ps).map((s) => [s.title, s.problems.map((p) => `${p.number}:${p.cardId}`)])

describe('buildSections', () => {
  it('numbers straight through and keeps parts with their main question', () => {
    expect(layout([problem('hard', 'Hard'), problem('easy', 'Easy'), problem('part', 'Hard', 'easy'), problem('part2', 'Easy', 'easy')])).toEqual([
      ['Warm up', ['1:easy', '1a:part', '1b:part2']],
      ['Hard', ['2:hard']],
    ])
  })

  it('lets a sub-question stand alone when its main question is not here', () => {
    expect(layout([problem('part', 'Easy', 'elsewhere')])).toEqual([['Warm up', ['1:part']]])
  })

  it('gives an ordinary set one untitled section in its own order', () => {
    expect(layout([problem('b', null), problem('a', null)])).toEqual([[null, ['1:b', '2:a']]])
  })

  it('has letters past z', () => {
    expect([0, 25, 26, 27, 52].map(partLetter)).toEqual(['a', 'z', 'aa', 'ab', 'ba'])
  })
})

describe('practice', () => {
  const row = (id: string, over: Partial<PracticeRow> = {}): PracticeRow => ({
    cardId: id, externalId: id, parentExternalId: null, topic: 'A', difficulty: 'Easy', questionType: 'Concept', banks: [], core: false, last: null, ...over,
  })

  it('reads filters from the URL and ignores nonsense', () => {
    expect(readPracticeFilters({ topic: ['A', 'B'], difficulty: 'Hard', bank: '', core: '1', status: 'x', count: '9999', seed: '-3' })).toEqual({
      topics: ['A', 'B'], difficulties: ['Hard'], types: [], bank: null, coreOnly: true, status: 'any', count: 20, seed: 1,
    })
  })

  it('applies every filter together', () => {
    const f = readPracticeFilters({ topic: 'A', bank: 'X', core: '1', status: 'missed' })
    const hit = row('1', { banks: ['X', 'Y'], core: true, last: 'missed' })
    expect(matchesPractice(hit, f)).toBe(true)
    for (const over of [{ topic: 'B' }, { banks: ['Y'] }, { core: false }, { last: 'got' as const }, { last: null }]) {
      expect(matchesPractice({ ...hit, ...over }, f)).toBe(false)
    }
  })

  it('draws the same problems for the same seed whatever order the rows arrive in', () => {
    const rows = Array.from({ length: 60 }, (_, i) => row(String(i)))
    const f = readPracticeFilters({ count: '10' })
    expect(pickPractice(rows, f)).toHaveLength(10)
    expect(pickPractice([...rows].reverse(), f)).toEqual(pickPractice(rows, f))
    expect(pickPractice(rows, { ...f, seed: 2 })).not.toEqual(pickPractice(rows, f))
  })
})

it('askedAt names the bank and when, once each', () => {
  expect(askedAt([{ source: 'g' }, { source: 'a', bank: 'X', round: 'R1', year: 2023 }, { source: 'b', bank: 'X', round: 'R1', year: '2023' }, { source: 'c', bank: 'Y' }])).toEqual(['X, R1 2023', 'Y'])
})
