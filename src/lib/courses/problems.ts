import { mulberry32, shuffle } from '@/lib/games/rng'
import { DIFFICULTIES, type BankRef } from './bank'

/**
 * A set as a problem set: numbered problems in sections, answers held back.
 * Pure and client-safe. Works on any set; imported cards carry labels that add
 * sections, sub-questions and "asked at".
 */

export interface ProblemLabels {
  externalId: string
  parentExternalId: string | null
  topic: string
  difficulty: string
  questionType: string
  core: boolean
  answerKind: string
  reviewed: boolean
}

export type LastResult = 'got' | 'missed' | null

export interface Problem {
  cardId: string
  setId: string
  question: string
  answer: string
  /** Pictures and files on either side. The text is in the two fields above. */
  media: { side: 'term' | 'definition'; type: 'image' | 'video' | 'file'; assetId: string; text?: string }[]
  labels: ProblemLabels | null
  /** The main question's text, when this is a sub-question. */
  parentQuestion: string | null
  /** "Evercore, Superday 2023" */
  askedAt: string[]
  otherWordings: string[]
  last: LastResult
  response: string
  /** A card this learner added beside the set. */
  mine?: boolean
}

export interface NumberedProblem extends Problem {
  /** "4", or "4b" for a sub-question under problem 4. */
  number: string
  isSub: boolean
}

export interface ProblemSection {
  key: string
  title: string | null
  problems: NumberedProblem[]
}

const SECTION_TITLES: Record<string, string> = { Easy: 'Warm up', Medium: 'Standard', Hard: 'Hard', mine: 'Your cards' }

/** "a".."z", then "aa": a main question can have any number of parts. */
export function partLetter(i: number): string {
  const letter = String.fromCharCode(97 + (i % 26))
  return i < 26 ? letter : partLetter(Math.floor(i / 26) - 1) + letter
}

/**
 * Number the problems and split them by difficulty.
 *
 * A sub-question sits under its main one, in the MAIN one's section. One whose
 * main question is not on the page stands alone; the page says what it was a
 * part of. Cards with no labels keep their order in one untitled section.
 * `inOrder` keeps the order given, in one untitled section.
 */
export function buildSections(problems: readonly Problem[], inOrder = false): ProblemSection[] {
  const here = new Map(problems.filter((p) => p.labels).map((p) => [p.labels!.externalId, p]))
  const parentOf = (p: Problem) => (p.labels?.parentExternalId ? here.get(p.labels.parentExternalId) : undefined)
  const children = new Map<Problem, Problem[]>()
  const tops: Problem[] = []
  for (const p of problems) {
    const parent = parentOf(p)
    if (!parent || parent === p) tops.push(p)
    else children.set(parent, [...(children.get(parent) ?? []), p])
  }

  const sectionOf = (p: Problem) => (inOrder ? '' : p.mine ? 'mine' : p.labels ? p.labels.difficulty : '')
  const keys = [...new Set(tops.map(sectionOf))].sort((a, b) => rank(a) - rank(b))
  let n = 0
  return keys.map((key) => ({
    key,
    title: key === '' ? (keys.some((k) => k !== '' && k !== 'mine') ? 'Other problems' : null) : SECTION_TITLES[key] ?? key,
    problems: tops.filter((p) => sectionOf(p) === key).flatMap((p) => {
      n++
      const parts: Problem[] = []
      const visit = (q: Problem) => { for (const c of children.get(q) ?? []) { parts.push(c); visit(c) } }
      visit(p)
      return [
        { ...p, number: String(n), isSub: false },
        ...parts.map((c, i) => ({ ...c, number: `${n}${partLetter(i)}`, isSub: true })),
      ]
    }),
  }))
}

function rank(key: string): number {
  if (key === 'mine') return DIFFICULTIES.length + 1
  const i = (DIFFICULTIES as readonly string[]).indexOf(key)
  return i === -1 ? DIFFICULTIES.length : i
}

export function askedAt(refs: readonly BankRef[]): string[] {
  return [
    ...new Set(
      refs.flatMap((r) => {
        if (!r.bank) return []
        const when = [r.round, r.year].filter(Boolean).join(' ')
        return [when ? `${r.bank}, ${when}` : r.bank]
      }),
    ),
  ]
}

// --- mixed practice ------------------------------------------------------

export interface PracticeFilters {
  topics: string[]
  difficulties: string[]
  types: string[]
  bank: string | null
  coreOnly: boolean
  status: 'any' | 'new' | 'missed'
  count: number
  seed: number
}

export const PRACTICE_COUNTS = [10, 20, 40] as const

export interface PracticeRow {
  cardId: string
  externalId: string
  parentExternalId: string | null
  topic: string
  difficulty: string
  questionType: string
  banks: string[]
  core: boolean
  last: LastResult
}

type Params = Record<string, string | string[] | undefined>
const list = (v: string | string[] | undefined): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean)
const one = (v: string | string[] | undefined): string | undefined => list(v)[0]

export function readPracticeFilters(sp: Params): PracticeFilters {
  const count = Number(one(sp.count))
  const seed = Number(one(sp.seed))
  const status = one(sp.status)
  return {
    topics: list(sp.topic),
    difficulties: list(sp.difficulty),
    types: list(sp.type),
    bank: one(sp.bank) ?? null,
    coreOnly: one(sp.core) === '1',
    status: status === 'new' || status === 'missed' ? status : 'any',
    count: (PRACTICE_COUNTS as readonly number[]).includes(count) ? count : PRACTICE_COUNTS[1],
    seed: Number.isSafeInteger(seed) && seed > 0 ? seed : 1,
  }
}

export function matchesPractice(r: PracticeRow, f: PracticeFilters): boolean {
  return (
    (f.topics.length === 0 || f.topics.includes(r.topic)) &&
    (f.difficulties.length === 0 || f.difficulties.includes(r.difficulty)) &&
    (f.types.length === 0 || f.types.includes(r.questionType)) &&
    (f.bank === null || r.banks.includes(f.bank)) &&
    (!f.coreOnly || r.core) &&
    (f.status === 'any' || (f.status === 'new' ? r.last === null : r.last === 'missed'))
  )
}

/** The draw: same filters and seed, same problems, so a reload keeps your place. */
export function pickPractice(rows: readonly PracticeRow[], f: PracticeFilters): string[] {
  const pool = rows.filter((r) => matchesPractice(r, f)).sort((a, b) => (a.externalId < b.externalId ? -1 : 1))
  return shuffle(pool, mulberry32(f.seed)).slice(0, f.count).map((r) => r.cardId)
}

/** Option values with counts, most common first. */
export function facet(values: readonly string[]): { value: string; count: number }[] {
  const m = new Map<string, number>()
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1)
  return [...m].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}
