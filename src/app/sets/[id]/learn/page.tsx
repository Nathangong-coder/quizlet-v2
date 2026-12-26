import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { auth } from '@/auth'
import { LearnSteps } from '@/components/lessons/LearnSteps'
import { buttonVariants } from '@/components/ui/button'
import { loadLearn } from '@/lib/lessons/load'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Learn', robots: { index: false, follow: false } }

/**
 * `/sets/[id]/learn` - the set's lesson, one section at a time, with your notes
 * beside it. Opens where you left off. Readable by whoever can read the set
 * (`loadLearn` composes the guard).
 */
export default async function LearnPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const [{ id }, { step }] = await Promise.all([params, searchParams])
  const session = await auth()
  const viewerId = session?.user?.id ?? null
  const page = await loadLearn(viewerId, id)
  if (!page) notFound()
  const { set, lesson, sections, isOwner } = page

  const asked = Number(step)
  const unread = sections.findIndex((s) => !s.read)
  const start = Number.isInteger(asked) && asked > 0 ? asked - 1 : Math.max(unread, 0)

  return (
    <article className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap justify-between gap-3 text-sm text-muted-foreground">
        <Link href={lesson ? `/courses/${lesson.courseId}` : `/sets/${set.id}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{lesson ? lesson.courseTitle : 'Back to the set'}</Link>
        <span className="flex gap-4">
          {isOwner && sections.length > 0 && <Link href={`/sets/${set.id}/learn/edit`} className="hover:text-foreground">Edit lesson</Link>}
          <Link href={`/sets/${set.id}/problems`} className="hover:text-foreground">Problems</Link>
          <Link href={`/sets/${set.id}`} className="hover:text-foreground">Flashcards and quiz</Link>
        </span>
      </div>
      <header className="mb-8">
        {lesson && <p className="label">{lesson.moduleTitle}</p>}
        <h1 className="mt-1 font-heading text-3xl font-bold tracking-tight">{lesson ? lesson.title : set.title}</h1>
      </header>
      {sections.length > 0 ? <LearnSteps key={set.id} page={page} signedIn={viewerId !== null} start={start} /> : (
        <div className="py-10">
          <p className="mb-4 text-muted-foreground">Nobody has written a lesson for this set yet.</p>
          <Link href={isOwner ? `/sets/${set.id}/learn/edit` : `/sets/${set.id}/problems`} className={cn(buttonVariants())}>{isOwner ? 'Write the lesson' : 'Go to the problems'}</Link>
        </div>
      )}
    </article>
  )
}
