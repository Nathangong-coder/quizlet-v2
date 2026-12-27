import { describe, expect, it } from 'vitest'
import { cut, locate, makeAnchor, wholeWords } from '@/lib/lessons/anchor'

const text = 'Cash rises. Debt falls. Later, cash rises again.'
const on = (t: string, from: number, to: number) => makeAnchor(t, from, to)!

describe('a highlight', () => {
  it('drops stray spaces, and refuses nothing at all', () => {
    expect(on(text, 11, 24).quote).toBe('Debt falls.')
    expect(makeAnchor(text, 11, 12)).toBeNull()
  })

  it('is found where it was, moved, or not at all', () => {
    const a = on(text, 12, 23)
    expect(locate(text, a)).toBe(12)
    expect(locate(`New opening. ${text}`, a)).toBe(25)
    expect(locate(text.replace('Debt falls.', 'Debt drops.'), a)).toBeNull()
  })

  it('goes back to the right one of two identical passages', () => {
    const t = 'Assets: cash up. Debts: cash up. End.'
    const second = on(t, t.lastIndexOf('cash up'), t.lastIndexOf('cash up') + 7)
    const edited = `Now with a much longer introduction before it. ${t}`
    expect(locate(edited, second)).toBe(edited.lastIndexOf('cash up'))
  })
})

it('takes in whole words, and nothing more', () => {
  const w = (from: number, to: number) => text.slice(...wholeWords(text, from, to))
  expect(w(2, 8)).toBe('Cash rises')
  expect(w(4, 14)).toBe('rises. Debt')
  expect(w(5, 11)).toBe('rises.')
  expect(wholeWords(text, 11, 12)).toEqual([12, 12])
})

it('cuts text at every edge, keeps bold, and puts the later highlight on top', () => {
  const runs = [{ text: 'abcd', bold: false }, { text: 'efgh', bold: true }]
  const pieces = cut(10, runs, [{ id: 'a', color: 'yellow', start: 12, end: 16 }, { id: 'b', color: 'blue', start: 15, end: 30 }])
  expect(pieces.map((p) => [p.text, p.bold, p.at, p.mark?.id])).toEqual([['ab', false, 10, undefined], ['cd', false, 12, 'a'], ['e', true, 14, 'a'], ['f', true, 15, 'b'], ['gh', true, 16, 'b']])
})
