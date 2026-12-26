'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { chooseLessons } from '@/actions/lessons'
import { Button } from '@/components/ui/button'
import type { CourseModule } from '@/lib/courses/load'

/** Tick the lessons you want. The rest leave your outline, totals and practice. */
export function ChooseLessons({ courseId, modules }: { courseId: string; modules: CourseModule[] }) {
  const router = useRouter()
  const all = modules.flatMap((m) => m.lessons)
  const [on, setOn] = useState<ReadonlySet<string>>(new Set(all.filter((l) => !l.leftOut).map((l) => l.id)))
  const [busy, setBusy] = useState(false)
  const chosen = all.filter((l) => on.has(l.id))

  function toggle(ids: string[], value: boolean) {
    const next = new Set(on)
    for (const id of ids) if (value) next.add(id); else next.delete(id)
    setOn(next)
  }

  async function save() {
    setBusy(true)
    const r = await chooseLessons(courseId, all.filter((l) => !on.has(l.id)).map((l) => l.id)).catch(() => ({ success: false as const, error: 'Not saved. Check your connection.' }))
    setBusy(false)
    if (!r.success) { toast.error(r.error); return }
    router.push(`/courses/${courseId}`)
    router.refresh()
  }

  return (
    <div>
      <div className="mb-4 flex gap-2">
        <Button size="sm" variant="outline" onClick={() => toggle(all.map((l) => l.id), true)}>Choose all</Button>
        <Button size="sm" variant="outline" onClick={() => setOn(new Set())}>Clear all</Button>
      </div>
      <ul className="space-y-3">
        {modules.map((m) => {
          const ids = m.lessons.map((l) => l.id)
          const count = ids.filter((id) => on.has(id)).length
          return (
            <li key={m.key} className="rounded-xl border border-border bg-card">
              <label className="flex cursor-pointer items-center gap-3 px-4 py-3 font-semibold">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={count === ids.length} ref={(el) => { if (el) el.indeterminate = count > 0 && count < ids.length }} onChange={(e) => toggle(ids, e.target.checked)} />
                <span className="mr-auto">{m.title}</span>
                <span className="metric text-xs font-normal text-muted-foreground">{count} of {ids.length}</span>
              </label>
              <ul className="grid gap-x-6 border-t border-border px-4 py-2 sm:grid-cols-2">
                {m.lessons.map((l) => (
                  <li key={l.id}>
                    <label className="flex cursor-pointer items-start gap-3 py-1.5 text-sm">
                      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={on.has(l.id)} onChange={(e) => toggle([l.id], e.target.checked)} />
                      <span>{l.title} <span className="metric text-xs text-muted-foreground">{l.cards}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
      <div className="sticky bottom-0 mt-6 flex items-center gap-4 border-t border-border bg-background py-4">
        <Button disabled={busy || chosen.length === 0} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {chosen.length === 0 ? 'Keep at least one lesson.' : `${chosen.length} of ${all.length} lessons, ${chosen.reduce((n, l) => n + l.cards, 0).toLocaleString('en-US')} problems`}
        </p>
      </div>
    </div>
  )
}
