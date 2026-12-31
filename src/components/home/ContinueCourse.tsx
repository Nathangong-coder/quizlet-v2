import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import type { ContinueLesson } from '@/lib/courses/continue'

/** One line back into the course. Quiet: studying is what this page is for. */
export function ContinueCourse({ lesson }: { lesson: ContinueLesson }) {
  const started = lesson.sectionsRead > 0
  return (
    <section aria-label="Your course" className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-border bg-card px-5 py-4">
      <div className="min-w-0">
        <p className="font-semibold">{started ? 'Finish' : 'Next lesson'}: {lesson.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          <Link href={`/courses/${lesson.courseId}`} className="underline-offset-4 hover:text-foreground hover:underline">{lesson.courseTitle}</Link>
          {started && `, ${lesson.sectionsRead} of ${lesson.sections} parts read`}
        </p>
      </div>
      <Link href={`/sets/${lesson.setId}${lesson.sections > 0 ? '/learn' : ''}`} className={buttonVariants({ variant: 'outline' })}>{started ? 'Keep reading' : 'Start the lesson'}</Link>
    </section>
  )
}
