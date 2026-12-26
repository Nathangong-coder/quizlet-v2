import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CurriculumSchema } from '@/lib/courses/curriculum'
import { canonical, fromRow, LessonsFileSchema, MAX_SECTIONS, notesToSections, SectionSchema, toBlocks } from '@/lib/lessons/sections'

const json = (f: string) => JSON.parse(readFileSync(join(process.cwd(), 'scripts/data', f), 'utf8'))

describe('the committed lessons', () => {
  const lessons = LessonsFileSchema.parse(json('ib-question-bank.lessons.json'))

  it('teaches every lesson in the outline, and nothing that is not in it', () => {
    const keys = CurriculumSchema.parse(json('ib-question-bank.curriculum.json')).modules.flatMap((m) => m.lessons.map((l) => l.key))
    expect(Object.keys(lessons).sort()).toEqual([...keys].sort())
  })

  it('gives every section a quick check and a title of its own within its lesson', () => {
    for (const [key, sections] of Object.entries(lessons)) {
      expect(new Set(sections.map((s) => s.title)).size, key).toBe(sections.length)
      for (const s of sections) expect(s.check, `${key}: ${s.title}`).toBeTruthy()
    }
  })
})

describe('sections', () => {
  it('needs something to read', () => {
    expect(SectionSchema.safeParse({ title: 'T', body: ' ' }).success).toBe(false)
    expect(SectionSchema.safeParse({ title: 'T', body: '', example: { prompt: 'P', steps: ['1'] } }).success).toBe(true)
  })

  it('hashes the same whatever key order the database returns', () => {
    const row = { title: 'T', body: 'B', checkQuestion: 'Q', checkAnswer: 'A' }
    expect(canonical([fromRow({ ...row, example: { steps: ['1'], prompt: 'P' } })])).toBe(canonical([fromRow({ ...row, example: { prompt: 'P', steps: ['1'] } })]))
  })

  it('reads paragraphs and bullets, and leaves markup as text', () => {
    expect(toBlocks('One\nstill one\n\n- a\n- <b>b</b>\nTwo')).toEqual([
      { kind: 'p', text: 'One still one' }, { kind: 'ul', items: ['a', '<b>b</b>'] }, { kind: 'p', text: 'Two' },
    ])
  })
})

describe('notesToSections', () => {
  const titles = (s: string) => notesToSections(s).map((x) => x.title)

  it('splits on # lines and keeps what came before the first', () => {
    expect(notesToSections('intro\n# One\na\n\nb\n## Two\nc')).toMatchObject([{ title: 'Introduction', body: 'intro' }, { title: 'One', body: 'a\n\nb' }, { title: 'Two', body: 'c' }])
  })

  it('without headings, splits on blank lines and uses a first line only if it reads like a title', () => {
    expect(titles('Working capital:\nIt is cash tied up.\n\nA full sentence.\nAnother.\n\n- a\n- b')).toEqual(['Working capital', 'Part 2', 'Part 3'])
  })

  it('never drops text from a very long note', () => {
    const made = notesToSections(Array.from({ length: MAX_SECTIONS + 5 }, (_, i) => `para ${i}`).join('\n\n'))
    expect(made).toHaveLength(MAX_SECTIONS)
    expect(made.at(-1)!.body).toContain(`para ${MAX_SECTIONS + 4}`)
    expect(notesToSections('  \n ')).toEqual([])
  })
})
