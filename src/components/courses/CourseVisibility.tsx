'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { setCourseVisibility } from '@/actions/courses'
import { cn } from '@/lib/utils'

const OPTIONS = [
  { value: 'private', label: 'Only me' },
  { value: 'members', label: 'Anyone signed in' },
] as const

export function CourseVisibility({ courseId, visibility }: { courseId: string; visibility: string | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()

  function choose(value: (typeof OPTIONS)[number]['value']) {
    if (value === visibility) return
    start(async () => {
      const r = await setCourseVisibility(courseId, value)
      if (!r.success) { toast.error(r.error); return }
      toast.success(value === 'members' ? 'Everyone with an account can now study this course' : 'This course is now private')
      router.refresh()
    })
  }

  return (
    <div>
      <p className="label mb-1.5">Who can study it</p>
      <div className="inline-flex rounded-lg border border-border bg-card p-0.5" role="radiogroup" aria-label="Who can study this course">
        {OPTIONS.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={visibility === o.value} disabled={pending} onClick={() => choose(o.value)} className={cn('rounded-md px-3 py-1.5 text-sm', visibility === o.value ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:text-foreground')}>
            {o.label}
          </button>
        ))}
      </div>
      {visibility === null && <p className="mt-1 text-xs text-muted-foreground">Lessons differ right now. Choosing one sets them all.</p>}
    </div>
  )
}
