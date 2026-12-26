import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { Progress } from '@/components/courses/Progress'
import { PageHeader } from '@/components/ui/page-header'
import { loadCourses } from '@/lib/courses/load'

export const metadata: Metadata = { title: 'Courses' }

export default async function CoursesPage() {
  const session = await auth()
  if (!session?.user?.id) redirect('/login?callbackUrl=%2Fcourses')
  const courses = await loadCourses(session.user.id)

  return (
    <div className="max-w-5xl">
      <PageHeader title="Courses" lede="Short lessons in order: the key ideas, then a problem set. Every lesson is also a flashcard set." />
      {courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          No courses yet. You can still turn any set into a problem set: open it and choose <strong>Problem set</strong>.
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {courses.map((c) => (
            <li key={c.id}>
              <Link href={`/courses/${c.id}`} className="flex h-full flex-col rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-sm)] transition-[border-color] hover:border-primary/60">
                <h2 className="font-heading text-lg font-bold">{c.title}</h2>
                {c.description && <p className="mt-1.5 text-sm text-muted-foreground">{c.description}</p>}
                <p className="mb-2 mt-auto pt-4 text-xs text-muted-foreground">
                  <span className="metric">{c.lessons}</span> lessons · <span className="metric">{c.cards.toLocaleString('en-US')}</span> problems · <span className="metric">{c.got}</span> right last time
                </p>
                <Progress tally={c} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
