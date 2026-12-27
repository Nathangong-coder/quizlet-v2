import { z } from 'zod'

/**
 * The question-bank file, and the vocabulary an imported card carries.
 *
 * Client-importable: no Prisma, no node:crypto. The bank itself is NOT in this
 * repo and must not be added to it — it holds material from paid guides, and
 * this repo is public. See docs/superpowers/specs/2026-12-26-question-bank-courses-design.md.
 */

export const DIFFICULTIES = ['Easy', 'Medium', 'Hard'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

export function isDifficulty(v: string): v is Difficulty {
  return (DIFFICULTIES as readonly string[]).includes(v)
}

/** Unknown values sort with Medium rather than vanishing. */
export function difficultyRank(v: string): number {
  const i = (DIFFICULTIES as readonly string[]).indexOf(v)
  return i === -1 ? 1 : i
}

/** The bank's own question types, for the owner's picker. Not a closed set: an
 *  import accepts any string. */
export const QUESTION_TYPES = [
  'Concept', 'Calculation', 'Multi-step', 'Statement walkthrough', 'Process / how-to', 'Judgment',
  'Market view', 'Brainteaser', 'Story', 'Motivation & fit', 'Situational',
] as const

export const ANSWER_KINDS = ['answer', 'guide'] as const
export type AnswerKind = (typeof ANSWER_KINDS)[number]

/** A guide is a list of what to cover, never an answer to recite. */
export const GUIDE_LABEL = 'What to cover in your answer'
export const NO_ANSWER_TEXT = 'No answer written yet.'

const RefSchema = z.object({
  source: z.string(),
  bank: z.string().nullish(),
  round: z.string().nullish(),
  reported: z.union([z.string(), z.number(), z.boolean()]).nullish(),
  year: z.union([z.string(), z.number()]).nullish(),
})
export type BankRef = z.infer<typeof RefSchema>

export const BankQuestionSchema = z.object({
  id: z.string().min(1),
  parent: z.string().min(1).nullish(),
  q: z.string().min(1),
  answer: z.string().nullish(),
  answerKind: z.enum(ANSWER_KINDS).default('answer'),
  category: z.string(),
  topic: z.string(),
  subtopic: z.string().nullish(),
  difficulty: z.enum(DIFFICULTIES),
  type: z.string(),
  /** The short list to learn first. */
  core: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
  variants: z.array(z.string()).default([]),
  refs: z.array(RefSchema).default([]),
})
export type BankQuestion = z.infer<typeof BankQuestionSchema>

export const BankNoteSchema = z.object({
  bank: z.string().nullish(),
  round: z.string().nullish(),
  year: z.union([z.string(), z.number()]).nullish(),
  note: z.string(),
  source: z.string().nullish(),
})
export type BankNote = z.infer<typeof BankNoteSchema>

export const BankFileSchema = z
  .object({
    version: z.number().int().optional(),
    updated: z.string().optional(),
    questions: z.array(BankQuestionSchema).min(1),
    notes: z.array(BankNoteSchema).default([]),
  })
  .superRefine((bank, ctx) => {
    const seen = new Set<string>()
    for (const q of bank.questions) {
      if (seen.has(q.id)) ctx.addIssue({ code: 'custom', message: `Question id ${q.id} appears twice` })
      seen.add(q.id)
    }
  })
export type BankFile = z.infer<typeof BankFileSchema>

/** The card's answer side. The label is part of the stored text so every
 *  surface — flashcards, Review, quizzes, print — says what a guide is. */
export function answerText(q: Pick<BankQuestion, 'answer' | 'answerKind'>): string {
  const body = q.answer?.trim()
  if (!body) return NO_ANSWER_TEXT
  return q.answerKind === 'guide' ? `${GUIDE_LABEL}:\n${body}` : body
}

/** The same text without the label, for a page that prints its own heading. */
export function stripGuideLabel(definition: string): string {
  const prefix = `${GUIDE_LABEL}:\n`
  return definition.startsWith(prefix) ? definition.slice(prefix.length) : definition
}

export function distinctBanks(refs: readonly BankRef[]): string[] {
  return [...new Set(refs.map((r) => r.bank?.trim()).filter((b): b is string => Boolean(b)))].sort()
}
