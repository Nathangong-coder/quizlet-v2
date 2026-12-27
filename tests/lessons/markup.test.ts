import { describe, expect, it } from 'vitest'
import { isRight, parseLecture, parseNumber, recap, type Block } from '@/lib/lessons/markup'

const kinds = (body: string) => parseLecture(body).blocks.map((b) => b.kind)
const first = (body: string) => parseLecture(body).blocks[0]
const words = (b: Block) => ('text' in b ? b.text.text : '')

describe('parseLecture', () => {
  it('reads older, plain lessons exactly as before', () => {
    const { blocks } = parseLecture('One\nstill one\n\n- a\n- <b>b</b>\nTwo')
    expect(blocks.map((b) => (b.kind === 'list' ? b.items.map((i) => i.text) : words(b)))).toEqual(['One still one', ['a', '<b>b</b>'], 'Two'])
  })

  it('reads every kind of block', () => {
    expect(kinds('## H\ntext\n= a = b\n1. x\n2. y\n| a | b |\n|---|---|\n| 1 | 2 |')).toEqual(['h', 'p', 'formula', 'list', 'table'])
    expect(first('| a | b |\n|---|---|\n| 1 |')).toMatchObject({ head: [{ text: 'a' }, { text: 'b' }], rows: [[{ text: '1' }, { text: '' }]] })
    expect(first(':::detail Odd\nInside **it**.\n:::')).toMatchObject({ kind: 'note', note: 'detail', title: { text: 'Odd' }, body: [{ text: { runs: [{ text: 'Inside ', bold: false }, { text: 'it', bold: true }, { text: '.', bold: false }] } }] })
    expect(first(':::steps Do it\none\n\ntwo\n:::')).toMatchObject({ kind: 'steps', steps: [{ text: 'one' }, { text: 'two' }] })
    expect(first(':::choice Which?\n- no\n* yes\n> since\n:::')).toMatchObject({ kind: 'choice', options: [{ right: false }, { right: true, text: { text: 'yes' } }], why: { text: 'since' } })
    expect(first(':::number How much?\nanswer 1,250 $ within 5\n> since\n:::')).toMatchObject({ kind: 'number', answer: 1250, unit: '$', within: 5 })
    expect(first(':::model statements event=capex amount=50\nTry it.\n:::')).toMatchObject({ kind: 'model', model: 'statements', start: { event: 'capex', amount: '50' } })
  })

  it('never drops what an owner typed when a block is half written', () => {
    const { text } = parseLecture(':::choice Which?\n- a\n- b\n:::\n\n:::number N?\nanswer soon\n:::\n\n:::nonsense x\nstays\n:::\n\n:::remember\nno end')
    for (const s of ['Which?', 'a', 'N?', 'answer soon', ':::nonsense x', 'stays', 'no end']) expect(text).toContain(s)
  })

  it('gives every piece of text its true place in the plain text', () => {
    const { blocks, text } = parseLecture('**A** b\n\n- c **d**\n\n:::remember T\ne\n:::', { example: { prompt: 'p', steps: ['s'] }, check: { question: 'q', answer: 'a' } })
    let n = 0
    JSON.stringify(blocks, (_, v) => { if (v && typeof v === 'object' && 'at' in v && 'runs' in v) { n++; expect(text.slice(v.at, v.at + v.text.length)).toBe(v.text) } return v })
    expect(n).toBe(8)
    expect(text).toBe('A b\nc d\nT\ne\np\ns\nq\na')
  })

  it('collects the recap', () => {
    const r = recap(parseLecture(':::remember\n- a\n:::\n\nx\n\n:::detail Fine\nb\n:::').blocks)
    expect(r.remember).toHaveLength(1)
    expect(r.details.map((d) => d.title)).toEqual(['Fine'])
  })
})

describe('typed numbers', () => {
  it.each([['12.5', 12.5], ['$1,250', 1250], [' 9 %', 9], ['(40)', -40], ['2.5x', 2.5], ['50 days', 50], ['-3', -3]])('%s', (s, n) => expect(parseNumber(s)).toBe(n))
  it.each(['', 'ten', '1.2.3', '5 or 6'])('does not guess at "%s"', (s) => expect(parseNumber(s)).toBeNull())
  it('allows the stated margin and no more', () => {
    expect(isRight('874.3', { answer: 874, within: 3 })).toBe(true)
    expect(isRight('880', { answer: 874, within: 3 })).toBe(false)
  })
})
