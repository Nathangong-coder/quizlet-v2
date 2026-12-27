import { Prisma } from '@prisma/client'
import { textHash } from '@/lib/courses/plan'
import { canonical, type Section } from './sections'

export function sectionsHash(sections: readonly Section[]): string {
  return textHash(canonical(sections))
}

/**
 * Make the set's sections exactly `next`. A section that keeps its id keeps
 * who has read it, so fixing a typo does not send every learner back.
 */
export async function writeSections(tx: Prisma.TransactionClient, setId: string, next: readonly (Section & { id?: string })[]): Promise<void> {
  const have = new Set((await tx.lessonSection.findMany({ where: { setId }, select: { id: true } })).map((s) => s.id))
  // An id from the client counts only if it is one of THIS set's, and only once.
  const keep = new Set<string>()
  const rows = next.map((s, position) => {
    const id = s.id && have.has(s.id) && !keep.has(s.id) ? s.id : undefined
    if (id) keep.add(id)
    return {
      id,
      data: {
        position, title: s.title, body: s.body,
        example: s.example ? (s.example as Prisma.InputJsonValue) : Prisma.DbNull,
        checkQuestion: s.check?.question ?? null,
        checkAnswer: s.check?.answer ?? null,
      },
    }
  })
  await tx.lessonSection.deleteMany({ where: { setId, id: { notIn: [...keep] } } })
  for (const r of rows) if (r.id) await tx.lessonSection.update({ where: { id: r.id }, data: r.data })
  const fresh = rows.filter((r) => !r.id)
  if (fresh.length > 0) await tx.lessonSection.createMany({ data: fresh.map((r) => ({ setId, ...r.data })) })
}
