/**
 * Import a question bank as a course: modules -> lessons, each lesson an
 * ordinary set of 5-40 cards.
 *
 *   npm run import:bank -- --file ~/ib_question_bank.json --owner <handle|email> --dry-run
 *   npm run import:bank -- --file ~/ib_question_bank.json --owner <handle|email>
 *
 *   --dry-run      say what would change; write nothing
 *   --core-only    only the core questions
 *   --visibility   private (default) | members — for sets this run creates
 *   --curriculum   another outline file
 *   --lessons      another file of teaching text
 *   --cards        another file of short cards, one deck per lesson
 *
 * Safe to re-run: cards are matched on the question's id, study history is
 * kept, and an answer or a lesson you edited is never overwritten. Makes no AI
 * call. The bank file is private: keep it out of this repo.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { z } from 'zod'
import { prisma } from '../src/lib/db'
import { BankFileSchema } from '../src/lib/courses/bank'
import { CurriculumSchema } from '../src/lib/courses/curriculum'
import { importCourse } from '../src/lib/courses/import'
import { DecksFileSchema } from '../src/lib/lessons/deck'
import { LessonsFileSchema } from '../src/lib/lessons/sections'

function load<S extends z.ZodType>(path: string, schema: S, what: string): z.infer<S> {
  const file = path.startsWith('~/') ? join(homedir(), path.slice(2)) : path
  const parsed = schema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
  if (parsed.success) return parsed.data
  const lines = parsed.error.issues.slice(0, 10).map((i) => `  ${i.path.join('.') || '(file)'}: ${i.message}`)
  throw new Error(`${what} is not valid (${parsed.error.issues.length} problems):\n${lines.join('\n')}`)
}

async function main() {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      owner: { type: 'string' },
      curriculum: { type: 'string', default: 'scripts/data/ib-question-bank.curriculum.json' },
      lessons: { type: 'string', default: 'scripts/data/ib-question-bank.lessons.json' },
      cards: { type: 'string', default: 'scripts/data/ib-question-bank.cards.json' },
      visibility: { type: 'string' },
      'core-only': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
    },
  })
  if (!values.file || !values.owner) throw new Error('Usage: npm run import:bank -- --file <bank.json> --owner <handle|email> [--dry-run] [--core-only] [--visibility private|members]')
  const { visibility } = values
  if (visibility !== undefined && visibility !== 'private' && visibility !== 'members') throw new Error('--visibility must be private or members')

  const bank = load(values.file, BankFileSchema, 'The bank file')
  const curriculum = load(values.curriculum!, CurriculumSchema, 'The curriculum file')
  // Another outline has other lesson keys; the default text is not about them.
  const ownText = values.curriculum === 'scripts/data/ib-question-bank.curriculum.json' || values.lessons !== 'scripts/data/ib-question-bank.lessons.json'
  const lessons = ownText ? load(values.lessons!, LessonsFileSchema, 'The lessons file') : undefined
  const decks = ownText ? load(values.cards!, DecksFileSchema, 'The cards file') : undefined

  const owner = values.owner.replace(/^@/, '')
  const user = await prisma.user.findFirst({
    where: { OR: [{ handle: owner }, { email: owner.toLowerCase() }, { email: owner }] },
    select: { id: true, handle: true },
  })
  if (!user) throw new Error(`No account with the handle or email "${owner}"`)

  const dryRun = values['dry-run']!
  const r = await importCourse(prisma, { userId: user.id, bank, curriculum, lessons, decks, visibility, coreOnly: values['core-only'], dryRun })
  console.log(`${dryRun ? 'DRY RUN, nothing written. Would be' : 'Done'}: ${r.lessons} lessons; cards: ${r.created} created, ${r.updated} updated, ${r.unchanged} unchanged, ${r.moved} moved, ${r.archived} retired, ${r.restored} brought back.`)
  if (r.taught > 0) console.log(`Teaching text ${dryRun ? 'for' : 'written for'} ${r.taught} lessons.`)
  if (r.decks > 0) console.log(`Short cards for ${r.decks} lessons: ${r.deckCards} created, ${r.deckCardsUpdated} updated${r.deckCardsKept.length > 0 ? `, ${r.deckCardsKept.length} you edited left alone` : ''}.`)
  if (r.keptLessons.length > 0) console.log(`Kept your own text in ${r.keptLessons.length} lessons that have a newer version: ${r.keptLessons.join('; ')}`)
  if (r.keptAnswers.length > 0) {
    console.log(`Kept your answer on ${r.keptAnswers.length} cards the bank has since changed: ${r.keptAnswers.slice(0, 20).join(', ')}${r.keptAnswers.length > 20 ? ', …' : ''}`)
  }

  if (!dryRun && r.courseId) {
    const live = { courseId: r.courseId, archivedAt: null }
    const [total, core, mains, unanswered, byCategory] = await Promise.all([
      prisma.cardSource.count({ where: live }),
      prisma.cardSource.count({ where: { ...live, core: true } }),
      prisma.cardSource.count({ where: { ...live, parentExternalId: null } }),
      prisma.cardSource.count({ where: { ...live, card: { definition: '' } } }),
      prisma.cardSource.groupBy({ by: ['category'], where: live, _count: { _all: true } }),
    ])
    console.log(`In the course now: ${total} cards (${mains} main + ${total - mains} sub), ${core} core, ${unanswered} with a blank answer.`)
    console.log(`  ${byCategory.sort((a, b) => b._count._all - a._count._all).map((c) => `${c.category} ${c._count._all}`).join(' · ')}`)
    console.log(`Open /courses/${r.courseId}`)
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
