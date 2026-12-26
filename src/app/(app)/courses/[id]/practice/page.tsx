import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { auth } from '@/auth'
import { PracticeForm } from '@/components/courses/PracticeForm'
import { ProblemSet } from '@/components/courses/ProblemSet'
import { loadPractice } from '@/lib/courses/load'
import { readPracticeFilters } from '@/lib/courses/problems'

export const metadata: Metadata = { title: 'Mixed practice', robots: { index: false, follow: false } }

/**
 * `/courses/[id]/practice` — a problem set drawn from the whole course by
 * topic, difficulty, type, bank and what you have missed. Filters live in the
 * URL, and so does the seed: reloading keeps the same problems.
 */
export default async function PracticePage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const session = await auth()
  if (!session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent(`/courses/${id}/practice`)}`)
  const filters = readPracticeFilters(await searchParams)
  const page = await loadPractice(session.user.id, id, filters)
  if (!page) notFound()

  return (
    <div className="max-w-3xl">
      <Link href={`/courses/${id}`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{page.course.title}
      </Link>
      <h1 className="display">Mixed practice</h1>
      <PracticeForm action={`/courses/${id}/practice`} filters={filters} options={page.options} />
      <p className="mb-4 mt-6 text-sm text-muted-foreground">
        {page.matching === 0
          ? 'Nothing matches those filters. Take one off and try again.'
          : <>Showing <span className="metric">{page.problems.length}</span> of <span className="metric">{page.matching.toLocaleString('en-US')}</span> matching problems.</>}
      </p>
      {page.problems.length > 0 && (
        // Keyed on the draw: new problems must not inherit the last set's marks.
        <ProblemSet key={page.problems.map((p) => p.cardId).join()} problems={page.problems} signedIn isOwner={page.isOwner} setId={null} />
      )}
    </div>
  )
}
