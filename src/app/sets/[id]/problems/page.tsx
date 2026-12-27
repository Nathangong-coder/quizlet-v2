import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { auth } from '@/auth'
import { ProblemSet } from '@/components/courses/ProblemSet'
import { MyVersion } from '@/components/lessons/MyVersion'
import { NotesPanel } from '@/components/lessons/NotesPanel'
import { loadProblemSet } from '@/lib/courses/load'

export const metadata: Metadata = { title: 'Problem set', robots: { index: false, follow: false } }

/**
 * `/sets/[id]/problems` — any set as a problem set. For a course lesson it is
 * the lesson: key ideas first, then the problems, then the next lesson. A bare
 * route like the guide, so the page prints as the document it is. Readable by
 * whoever can read the set (`loadProblemSet` composes the guard).
 */
export default async function ProblemsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  const viewerId = session?.user?.id ?? null
  const page = await loadProblemSet(viewerId, id)
  if (!page) notFound()
  const { set, lesson, problems } = page
  const drafts = problems.filter((p) => p.labels && !p.labels.reviewed).length

  return (
    <article className="mx-auto max-w-3xl px-4 py-8 print:max-w-none print:px-0 print:py-0">
      <div className="mb-6 flex flex-wrap justify-between gap-3 text-sm text-muted-foreground print:hidden">
        <Link href={lesson ? `/courses/${lesson.courseId}` : `/sets/${set.id}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {lesson ? lesson.courseTitle : 'Back to the set'}
        </Link>
        <span className="flex gap-4">
          {page.sections > 0 && <Link href={`/sets/${set.id}/learn`} className="hover:text-foreground">Lesson</Link>}
          {lesson && <Link href={`/sets/${set.id}`} className="hover:text-foreground">Flashcards and quiz</Link>}
        </span>
      </div>

      <header className="mb-6">
        <p className="label">{lesson ? lesson.moduleTitle : 'Problem set'}</p>
        <h1 className="mt-1 font-heading text-3xl font-bold tracking-tight">{lesson ? lesson.title : set.title}</h1>
        {!lesson && set.description && <p className="lede mt-2">{set.description}</p>}
        <p className="mt-2 text-sm text-muted-foreground">
          {problems.length} {problems.length === 1 ? 'problem' : 'problems'}
          {drafts > 0 && ` · ${drafts === problems.length ? 'all answers are' : `${drafts} answers are`} drafts, so check anything that looks wrong`}
        </p>
      </header>

      {lesson && lesson.keyIdeas.length > 0 && (
        <section className="mb-8 rounded-xl border border-border bg-card p-5 break-inside-avoid" aria-labelledby="key-ideas">
          <h2 id="key-ideas" className="label mb-2.5">Key ideas</h2>
          <ul className="list-disc space-y-2.5 pl-5 marker:text-primary">
            {lesson.keyIdeas.map((idea) => (
              <li key={idea} className="pl-1 leading-relaxed">{idea}</li>
            ))}
          </ul>
        </section>
      )}

      {viewerId && (
        <details className="mb-6 rounded-xl border border-border px-5 py-3 print:hidden" open={page.note !== '' || undefined}>
          <summary className="cursor-pointer text-sm font-medium">{page.note ? 'Your notes' : 'Take notes'}</summary>
          <NotesPanel setId={set.id} initial={page.note} rows={6} className="mt-3" />
        </details>
      )}

      {problems.length === 0 ? (
        <p className="py-10 text-sm text-muted-foreground">{page.leftOut.length > 0 ? 'You have left out every problem here.' : 'This set has no cards yet.'}</p>
      ) : (
        <ProblemSet problems={problems} signedIn={viewerId !== null} isOwner={page.isOwner} setId={set.id} customize={viewerId !== null} />
      )}

      {viewerId && <MyVersion setId={set.id} leftOut={page.leftOut} />}

      {lesson && (
        <nav aria-label="Lessons" className="flex justify-between gap-4 border-t border-border pt-5 text-sm print:hidden">
          {lesson.prev ? <Link href={`/sets/${lesson.prev.setId}/learn`} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{lesson.prev.title}</Link> : <span />}
          {lesson.next && <Link href={`/sets/${lesson.next.setId}/learn`} className="inline-flex items-center gap-1.5 text-right font-semibold text-primary hover:underline underline-offset-4">Next: {lesson.next.title}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Link>}
        </nav>
      )}
    </article>
  )
}
