import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CurriculumSchema } from '@/lib/courses/curriculum'

const raw = JSON.parse(readFileSync(join(process.cwd(), 'scripts/data/ib-question-bank.curriculum.json'), 'utf8'))

describe('the committed question-bank outline', () => {
  const c = CurriculumSchema.parse(raw)
  const lessons = c.modules.flatMap((m) => m.lessons)

  it('places all 2,090 main questions', () => {
    // CurriculumSchema has already refused a question that is in two lessons.
    expect(lessons.reduce((n, l) => n + l.questions.length, 0)).toBe(2090)
  })

  it('holds ids and our own words only — never a question or an answer', () => {
    // This repo is public and the bank is not. If a field is added here, it
    // must not be one that carries bank text.
    for (const m of raw.modules) {
      expect(Object.keys(m).sort()).toEqual(['key', 'lessons', 'subject', 'summary', 'title'])
      for (const l of m.lessons) {
        expect(Object.keys(l).sort()).toEqual(['key', 'keyIdeas', 'questions', 'title'])
        for (const q of l.questions) expect(q).toMatch(/^[a-z]+-\d{4}$/)
      }
    }
  })

  it('gives every lesson something to read before the problems', () => {
    for (const l of lessons) expect(l.keyIdeas.length, l.key).toBeGreaterThan(0)
  })
})
