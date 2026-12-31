import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { deckPiece } from '@/lib/games/pieces'
import { cardHash, DecksFileSchema, planDeck, type DeckCard } from '@/lib/lessons/deck'
import { pickOpener } from '@/lib/lessons/load'
import type { Problem } from '@/lib/courses/problems'
import { LessonsFileSchema } from '@/lib/lessons/sections'
import { sameSections } from '@/lib/lessons/write'

const file = (name: string) => JSON.parse(readFileSync(join(process.cwd(), `scripts/data/ib-question-bank.${name}.json`), 'utf8'))

describe('the committed cards', () => {
  const decks = DecksFileSchema.parse(file('cards'))
  const lessons = LessonsFileSchema.parse(file('lessons'))

  it('gives every lesson a deck, filed under sections that exist', () => {
    expect(Object.keys(decks)).toEqual(Object.keys(lessons))
    for (const [key, deck] of Object.entries(decks)) {
      const titles = lessons[key].map((s) => s.title)
      for (const title of Object.keys(deck)) expect(titles, key).toContain(title)
    }
  })

  it('never repeats an id, or a front within a lesson', () => {
    const ids = Object.values(decks).flatMap((d) => Object.values(d).flat().map((c) => c[0]))
    expect(new Set(ids).size).toBe(ids.length)
    for (const [key, deck] of Object.entries(decks)) {
      const fronts = Object.values(deck).flat().map((c) => c[1].toLowerCase())
      expect(new Set(fronts).size, key).toBe(fronts.length)
    }
  })

  it('names each lesson section differently, so cards and highlights can find theirs', () => {
    for (const [key, sections] of Object.entries(lessons)) {
      expect(new Set(sections.map((s) => s.title)).size, key).toBe(sections.length)
      expect(sections.map((s) => s.title), key).not.toContain('The big picture')
    }
  })
})

describe('planDeck', () => {
  const have = (key: string, term: string, definition: string, was = [term, definition]): DeckCard => ({ cardId: `id-${key}`, key, term, definition, textHash: cardHash(was[0], was[1]), sectionId: null })

  it('creates, rewords, keeps what the owner edited, and drops what is gone', () => {
    const plan = planDeck(
      [have('same', 'Q', 'A'), have('old', 'Q1', 'A1'), have('mine', 'Q2', 'my words', ['Q2', 'A2']), have('gone', 'Q3', 'A3'), have('goneMine', 'Q4', 'my words', ['Q4', 'A4'])],
      { One: [['same', 'Q', 'A'], ['old', 'Q1', 'better'], ['new', 'Q9', 'A9']], Two: [['mine', 'Q2', 'newer']] },
    )
    expect(plan).toEqual({
      create: [{ key: 'new', term: 'Q9', definition: 'A9', section: 'One' }],
      rewrite: [{ cardId: 'id-old', term: 'Q1', definition: 'better' }],
      kept: ['mine'],
      drop: ['id-gone'],
    })
  })

  it('leaves an owner edit alone when the file has not changed', () => {
    expect(planDeck([have('k', 'Q', 'my words', ['Q', 'A'])], { One: [['k', 'Q', 'A']] })).toEqual({ create: [], rewrite: [], kept: [], drop: [] })
  })
})

describe('sameSections', () => {
  const s = (title: string) => ({ title, body: 'x', example: null, check: null })
  const old = [{ id: '1', title: 'The big picture' }, { id: '2', title: 'Rules' }]

  it('keeps a renamed section, by its place', () => {
    expect(sameSections(old, [s('A truck'), s('Rules')]).map((x) => x.id)).toEqual(['1', '2'])
  })
  it('follows a title that moved, and guesses nothing when the count changed', () => {
    expect(sameSections(old, [s('Rules'), s('The big picture')]).map((x) => x.id)).toEqual(['2', '1'])
    expect(sameSections(old, [s('A truck'), s('New'), s('Rules')]).map((x) => x.id)).toEqual([undefined, undefined, '2'])
  })
  it('never gives two sections the same row', () => {
    const ids = sameSections(old, [s('Rules'), s('Other')]).map((x) => x.id)
    expect(new Set(ids.filter(Boolean)).size).toBe(ids.filter(Boolean).length)
  })
})

describe('deckPiece', () => {
  it('asks for the short side, whichever that is, and skips a card with neither', () => {
    expect(deckPiece({ term: 'What is left after tax?', definition: 'Net income' })).toMatchObject({ prompt: 'What is left after tax?', answer: 'Net income' })
    expect(deckPiece({ term: 'Working capital', definition: 'Current assets less current liabilities, cash aside' })).toMatchObject({ answer: 'Working capital' })
    expect(deckPiece({ term: 'Why does it matter?', definition: 'Because a much longer sentence sits here' })).toBeNull()
  })
})

describe('pickOpener', () => {
  const p = (id: string, over: object = {}): Problem => ({ cardId: id, setId: 's', question: id, answer: '', media: [], parentQuestion: null, askedAt: [], otherWordings: [], last: null, response: '', labels: { externalId: id, parentExternalId: null, difficulty: 'Medium', questionType: 'Concept', core: false, answerKind: 'answer', reviewed: false, ...over } as Problem['labels'] })

  it('takes an easy question to learn first, whatever has been marked', () => {
    const list = [p('a'), p('b', { core: true, difficulty: 'Hard' }), p('c', { core: true, difficulty: 'Easy' }), p('d', { core: true, difficulty: 'Easy', parentExternalId: 'b' })]
    expect(pickOpener(list)?.cardId).toBe('c')
    expect(pickOpener(list.map((x) => ({ ...x, last: 'got' as const })))?.cardId).toBe('c')
  })
  it('has none for a set of ordinary cards', () => {
    expect(pickOpener([{ ...p('a'), labels: null }])).toBeNull()
  })
})
