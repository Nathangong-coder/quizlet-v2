import { z } from 'zod'

/**
 * A lesson: short sections read one at a time. Pure and client-safe.
 *
 * The text is plain, not Markdown: a blank line starts a paragraph and "- "
 * starts a bullet. That is all a lesson needs, and it means an owner can write
 * one in a textarea and nothing they type can turn into HTML.
 */

export const MAX_SECTIONS = 30

const short = (max: number) => z.string().trim().max(max)

export const SectionSchema = z
  .object({
    title: short(160).min(1, 'Every section needs a title'),
    body: short(12_000),
    example: z.object({ prompt: short(1000).min(1), steps: z.array(short(1000).min(1)).min(1).max(20) }).nullish(),
    check: z.object({ question: short(1000).min(1), answer: short(3000).min(1) }).nullish(),
  })
  .refine((s) => s.body !== '' || s.example, 'A section needs some text or a worked example')
export type Section = z.infer<typeof SectionSchema>

/** The committed lesson file: lesson key -> its sections. */
export const LessonsFileSchema = z.record(z.string(), z.array(SectionSchema).min(1).max(MAX_SECTIONS))
export type LessonsFile = z.infer<typeof LessonsFileSchema>

export interface SectionRow {
  title: string
  body: string
  example: unknown
  checkQuestion: string | null
  checkAnswer: string | null
}

const ExampleSchema = z.object({ prompt: z.string(), steps: z.array(z.string()) })

export function fromRow(r: SectionRow): Section {
  const example = ExampleSchema.safeParse(r.example)
  return {
    title: r.title,
    body: r.body,
    example: example.success ? example.data : null,
    check: r.checkQuestion && r.checkAnswer ? { question: r.checkQuestion, answer: r.checkAnswer } : null,
  }
}

/** One string per lesson, whatever order Postgres returns a JSON column's keys in. */
export function canonical(sections: readonly Section[]): string {
  return JSON.stringify(sections.map((s) => [s.title, s.body, s.example ? [s.example.prompt, ...s.example.steps] : null, s.check ? [s.check.question, s.check.answer] : null]))
}

export type Block = { kind: 'p'; text: string } | { kind: 'ul'; items: string[] }

export function toBlocks(body: string): Block[] {
  const out: Block[] = []
  for (const line of body.split('\n').map((l) => l.trim())) {
    const last = out[out.length - 1]
    if (line === '') { out.push({ kind: 'p', text: '' }); continue }
    if (/^[-•*]\s+/.test(line)) {
      const item = line.replace(/^[-•*]\s+/, '')
      if (last?.kind === 'ul') last.items.push(item)
      else out.push({ kind: 'ul', items: [item] })
    } else if (last?.kind === 'p' && last.text !== '') last.text += ` ${line}`
    else out.push({ kind: 'p', text: line })
  }
  return out.filter((b) => b.kind === 'ul' || b.text !== '')
}

/**
 * A learner's own notes as a first draft of a lesson. Lines starting "#" are
 * section titles. With none, each block between blank lines becomes a section,
 * titled by its first line when that line reads like a heading.
 */
export function notesToSections(body: string): Section[] {
  const text = body.replace(/\r\n?/g, '\n').trim()
  if (text === '') return []
  const lines = text.split('\n')
  const drafts: { title: string; body: string }[] = []
  if (lines.some((l) => /^#+\s+\S/.test(l))) {
    let open: { title: string; body: string } | null = null
    for (const l of lines) {
      const heading = l.match(/^#+\s+(\S.*)$/)
      if (heading) drafts.push((open = { title: heading[1], body: '' }))
      else if (open) open.body += `${l}\n`
      else if (l.trim() !== '') drafts.push((open = { title: 'Introduction', body: `${l}\n` }))
    }
  } else {
    for (const block of text.split(/\n\s*\n/)) {
      const [first, ...rest] = block.trim().split('\n')
      const heading = rest.length > 0 && first.length <= 80 && !/^[-•*]\s/.test(first) && !/[.!?]$/.test(first.trim())
      drafts.push(heading ? { title: first.replace(/:$/, ''), body: rest.join('\n') } : { title: '', body: block })
    }
  }
  // Past the limit, the rest joins the last section: nothing they wrote is dropped.
  const kept = drafts.slice(0, MAX_SECTIONS)
  for (const d of drafts.slice(MAX_SECTIONS)) kept[kept.length - 1].body += `\n\n${d.title}\n${d.body}`
  return kept.map((d, i) => ({ title: d.title.trim().slice(0, 160) || `Part ${i + 1}`, body: d.body.trim(), example: null, check: null }))
}
