import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CurriculumSchema } from '@/lib/courses/curriculum'
import { parseLecture, type Block } from '@/lib/lessons/markup'
import { findModel, startOf } from '@/lib/lessons/models'
import { canonical, fromRow, LessonsFileSchema, MAX_SECTIONS, notesToSections, SectionSchema } from '@/lib/lessons/sections'

const json = (f: string) => JSON.parse(readFileSync(join(process.cwd(), 'scripts/data', f), 'utf8'))

describe('the committed lessons', () => {
  const lessons = LessonsFileSchema.parse(json('ib-question-bank.lessons.json'))

  it('teaches every lesson in the outline, and nothing that is not in it', () => {
    const keys = CurriculumSchema.parse(json('ib-question-bank.curriculum.json')).modules.flatMap((m) => m.lessons.map((l) => l.key))
    expect(Object.keys(lessons).sort()).toEqual([...keys].sort())
  })

  const every = (blocks: readonly Block[]): Block[] => blocks.flatMap((b) => [b, ...('body' in b ? every(b.body) : [])])
  const parsed = Object.entries(lessons).flatMap(([key, sections]) => sections.map((s) => ({ key, where: `${key}: ${s.title}`, body: s.body, check: s.check, blocks: every(parseLecture(s.body, s).blocks) })))

  it('gives every section something to do and a title of its own within its lesson', () => {
    for (const [key, sections] of Object.entries(lessons)) expect(new Set(sections.map((s) => s.title)).size, key).toBe(sections.length)
    for (const s of parsed) expect(s.blocks.some((b) => ['reveal', 'steps', 'choice', 'number', 'model'].includes(b.kind)), s.where).toBe(true)
  })

  it('has no half-written block, unknown model or stray mark', () => {
    for (const s of parsed) {
      const opened = s.body.match(/^:::\w+/gm)?.length ?? 0
      expect(s.body.match(/^:::$/gm)?.length ?? 0, s.where).toBe(opened)
      const made = s.blocks.filter((b) => ['note', 'reveal', 'steps', 'choice', 'number', 'model'].includes(b.kind)).length
      expect(made - (s.check ? 1 : 0) - (parseLecture('', lessons[s.key].find((x) => x.body === s.body)!).blocks.filter((b) => b.kind === 'steps').length), s.where).toBe(opened)
      expect(parseLecture(s.body).text, s.where).not.toMatch(/\*\*|:::|^#/m)
      for (const b of s.blocks) {
        if (b.kind === 'choice' || b.kind === 'number') expect(b.why, s.where).toBeTruthy()
        if (b.kind !== 'model') continue
        const model = findModel(b.model)
        expect(model, `${s.where}: ${b.model}`).toBeTruthy()
        // A start value the model would ignore is a typo.
        const set = startOf(model!, b.start)
        for (const [k, v] of Object.entries(b.start)) expect(k === model!.choice?.key ? set.pick : String(set.n[k]), `${s.where}: ${k}`).toBe(v)
      }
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
