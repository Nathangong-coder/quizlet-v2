import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Check } from 'lucide-react'
import { auth } from '@/auth'
import { CourseVisibility } from '@/components/courses/CourseVisibility'
import { Progress } from '@/components/courses/Progress'
import { buttonVariants } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { loadCourse, type CourseLessonRow } from '@/lib/courses/load'
import type { BankNote } from '@/lib/courses/bank'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Course', robots: { index: false, follow: false } }

/** `/courses/[id]` — the outline: modules, their lessons, and how far you are. */
export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  if (!session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent(`/courses/${id}`)}`)
  const course = await loadCourse(session.user.id, id)
  if (!course) notFound()

  // Where to pick up: the first lesson with something unread or untried.
  const modules = course.modules.map((m) => ({ ...m, lessons: m.lessons.filter((l) => !l.leftOut) })).filter((m) => m.lessons.length > 0)
  const lessons = modules.flatMap((m) => m.lessons)
  const leftOut = course.modules.reduce((n, m) => n + m.lessons.length, 0) - lessons.length
  const next = lessons.find((l) => l.sectionsRead < l.sections || l.tried < l.cards)
  const started = course.tried > 0 || lessons.some((l) => l.sectionsRead > 0)
  const missed = course.tried - course.got

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={course.title}
        lede={course.description}
        action={next && <Link href={`/sets/${next.setId}/${next.sectionsRead < next.sections ? 'learn' : ''}`} className={cn(buttonVariants())}>{started ? 'Continue' : 'Start'}: {next.title}</Link>}
      />

      <div className="mb-8 flex flex-wrap items-end justify-between gap-6 rounded-xl border border-border bg-card p-5">
        <div className="min-w-60 flex-1">
          <p className="mb-2 text-sm">
            <span className="metric font-semibold">{course.got}</span> of <span className="metric">{course.cards.toLocaleString('en-US')}</span> right last time
            {missed > 0 && <span className="text-muted-foreground">, {missed} to redo</span>}
          </p>
          <Progress tally={course} />
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <Link href={`/courses/${id}/practice?core=1`} className="font-medium text-primary underline-offset-4 hover:underline">Questions to learn first</Link>
            <Link href={`/courses/${id}/practice`} className="text-primary underline-offset-4 hover:underline">Mixed practice</Link>
            {missed > 0 && <Link href={`/courses/${id}/practice?status=missed`} className="text-primary underline-offset-4 hover:underline">Redo what you missed</Link>}
          </p>
        </div>
        {course.isOwner && (
          <div>
            <CourseVisibility courseId={id} visibility={course.visibility} />
            <p className="mt-2 text-xs text-muted-foreground"><span className="metric">{course.reviewed}</span> of <span className="metric">{course.cards.toLocaleString('en-US')}</span> answers reviewed</p>
          </div>
        )}
      </div>

      <p className="mb-6 text-sm text-muted-foreground">
        {leftOut > 0 && `${leftOut} ${leftOut === 1 ? 'lesson' : 'lessons'} left out. `}
        <Link href={`/courses/${id}/customize`} className="font-medium text-primary underline-offset-4 hover:underline">Choose your lessons</Link>
      </p>

      <ol className="space-y-8">
        {modules.map((m, i) => (
          <li key={m.key}>
            <h2 className="font-heading text-xl font-bold"><span className="text-muted-foreground">{i + 1}.</span> {m.title}</h2>
            {m.summary && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{m.summary}</p>}
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
              {m.lessons.map((l) => (
                <li key={l.setId} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1 basis-64">
                    <h3 className="font-medium">{l.title}</h3>
                    <p className="mt-0.5 text-sm text-muted-foreground">{status(l)}</p>
                  </div>
                  <span className="flex gap-2">
                    {l.sections > 0 && <Link href={`/sets/${l.setId}/learn`} aria-label={`Lesson: ${l.title}`} className={buttonVariants({ variant: l === next && l.sectionsRead < l.sections ? 'default' : 'outline', size: 'sm' })}>Lesson{l.sectionsRead === l.sections && <Check className="h-3.5 w-3.5 text-success" aria-label="read" />}</Link>}
                    <Link href={`/sets/${l.setId}`} aria-label={`Study: ${l.title}`} className={buttonVariants({ variant: l === next && l.sectionsRead === l.sections ? 'default' : 'outline', size: 'sm' })}>Study</Link>
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      {course.notes.length > 0 && <Tips notes={course.notes} />}
    </div>
  )
}

/** Where you are with a lesson, in words. Nothing tried yet says how much there is. */
function status(l: CourseLessonRow): string {
  const parts: string[] = []
  if (l.sectionsRead > 0 && l.sectionsRead < l.sections) parts.push(`${l.sectionsRead} of ${l.sections} parts read`)
  if (l.tried > 0) parts.push(`${l.got} of ${l.cards} questions right`)
  return parts.length > 0 ? parts.join(', ') : `${l.cards} ${l.cards === 1 ? 'question' : 'questions'}`
}

function Tips({ notes }: { notes: BankNote[] }) {
  const byBank = new Map<string, BankNote[]>()
  for (const n of notes) byBank.set(n.bank ?? 'Other', [...(byBank.get(n.bank ?? 'Other') ?? []), n])
  const banks = [...byBank].sort(([a], [b]) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b)))
  return (
    <section className="mt-12" aria-labelledby="tips">
      <h2 id="tips" className="font-heading text-xl font-bold">What candidates reported, by bank</h2>
      <p className="mt-1 text-sm text-muted-foreground">Notes on how interviews ran. They may be out of date.</p>
      <dl className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
        {banks.map(([bank, rows]) => (
          <div key={bank} className="grid gap-x-6 gap-y-1 px-4 py-3 sm:grid-cols-[10rem_1fr]">
            <dt className="font-medium">{bank}</dt>
            <dd className="space-y-2 text-sm">
              {rows.map((n, i) => (
                <p key={i}>
                  {n.note}
                  {(n.round || n.year) && <span className="text-muted-foreground"> ({[n.round, n.year].filter(Boolean).join(', ')})</span>}
                </p>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
