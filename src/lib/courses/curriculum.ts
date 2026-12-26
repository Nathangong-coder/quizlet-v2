import { z } from 'zod'
import { isSubjectSlug } from '@/lib/subjects/taxonomy'
import { difficultyRank, type BankQuestion } from './bank'

/**
 * The course outline: modules -> lessons -> question ids. The committed file
 * (scripts/data/ib-question-bank.curriculum.json) holds ids, lesson titles and
 * key ideas only — never a question or an answer.
 */
const LessonSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  keyIdeas: z.array(z.string()),
  questions: z.array(z.string()),
})

const ModuleSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  subject: z.string().refine(isSubjectSlug, 'Unrecognised subject'),
  summary: z.string(),
  lessons: z.array(LessonSchema).min(1),
})

export const CurriculumSchema = z
  .object({
    key: z.string().min(1),
    title: z.string().min(1),
    description: z.string(),
    modules: z.array(ModuleSchema).min(1),
  })
  .superRefine((c, ctx) => {
    const lessons = new Set<string>()
    const questions = new Set<string>()
    for (const l of c.modules.flatMap((m) => m.lessons)) {
      if (lessons.has(l.key)) ctx.addIssue({ code: 'custom', message: `Lesson key ${l.key} appears twice` })
      lessons.add(l.key)
      for (const q of l.questions) {
        if (questions.has(q)) ctx.addIssue({ code: 'custom', message: `Question ${q} is in two lessons` })
        questions.add(q)
      }
    }
  })
export type Curriculum = z.infer<typeof CurriculumSchema>

export interface PlannedLesson {
  key: string
  title: string
  moduleKey: string
  moduleTitle: string
  moduleSummary: string
  modulePosition: number
  position: number
  subject: string | null
  keyIdeas: string[]
  /** In study order: Easy to Hard, core first within a level, each
   *  sub-question directly after its main question. */
  questions: BankQuestion[]
}

const MORE_KEY = 'more'

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

/**
 * Put every question in exactly one lesson.
 *
 * A sub-question follows its main one. If the main one is gone, it is treated
 * as a main question. Anything the outline has never heard of (a question
 * added to a newer export) lands in "More <topic> questions" rather than being
 * dropped, and a lesson with nothing left in it is skipped.
 */
export function planLessons(curriculum: Curriculum, questions: readonly BankQuestion[]): PlannedLesson[] {
  const byId = new Map(questions.map((q) => [q.id, q]))
  const isMain = (q: BankQuestion) => !q.parent || !byId.has(q.parent)
  const subs = new Map<string, BankQuestion[]>()
  for (const q of questions) {
    if (isMain(q)) continue
    const list = subs.get(q.parent!) ?? []
    list.push(q)
    subs.set(q.parent!, list)
  }

  const placed = new Set<string>()
  const expand = (mains: BankQuestion[]): BankQuestion[] => {
    const sorted = mains
      .map((q, i) => ({ q, i }))
      .sort((a, b) => difficultyRank(a.q.difficulty) - difficultyRank(b.q.difficulty) || Number(b.q.core) - Number(a.q.core) || a.i - b.i)
      .map((x) => x.q)
    const out: BankQuestion[] = []
    const visit = (q: BankQuestion) => {
      if (placed.has(q.id)) return
      placed.add(q.id)
      out.push(q)
      for (const s of subs.get(q.id) ?? []) visit(s)
    }
    sorted.forEach(visit)
    return out
  }

  const lessons: PlannedLesson[] = []
  curriculum.modules.forEach((m, modulePosition) => {
    m.lessons.forEach((l) => {
      const mains = l.questions.map((id) => byId.get(id)).filter((q): q is BankQuestion => q !== undefined && isMain(q))
      const expanded = expand(mains)
      if (expanded.length === 0) return
      lessons.push({
        key: l.key, title: l.title, moduleKey: m.key, moduleTitle: m.title, moduleSummary: m.summary,
        modulePosition, position: lessons.length, subject: m.subject, keyIdeas: l.keyIdeas, questions: expanded,
      })
    })
  })

  const left = questions.filter((q) => isMain(q) && !placed.has(q.id))
  for (const topic of [...new Set(left.map((q) => q.topic))].sort()) {
    lessons.push({
      key: `${MORE_KEY}-${slug(topic)}`, title: `More ${topic} questions`,
      moduleKey: MORE_KEY, moduleTitle: 'New questions', moduleSummary: 'Questions added since the course was laid out.',
      modulePosition: curriculum.modules.length, position: lessons.length, subject: null, keyIdeas: [],
      questions: expand(left.filter((q) => q.topic === topic)),
    })
  }

  // A cycle (a is b's sub, b is a's) has no main question, so nothing above
  // reaches it. Losing a question silently is the one unacceptable outcome.
  const lost = questions.filter((q) => !placed.has(q.id))
  if (lost.length > 0) throw new Error(`These questions are each other's sub-questions: ${lost.map((q) => q.id).join(', ')}`)
  return lessons
}
