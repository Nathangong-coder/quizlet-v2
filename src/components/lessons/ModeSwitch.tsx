import Link from 'next/link'
import { cn } from '@/lib/utils'

/** Lesson and Study, the two modes of one topic, for the pages outside the set's
 *  own tabs. Same names, same order. */
export function ModeSwitch({ setId, mode }: { setId: string; mode: 'lesson' | 'study' }) {
  const items = [{ key: 'lesson', label: 'Lesson', href: `/sets/${setId}/learn` }, { key: 'study', label: 'Study', href: `/sets/${setId}` }] as const
  return (
    <nav aria-label="Lesson or study" className="inline-flex rounded-full bg-muted p-1 text-sm">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === mode ? 'page' : undefined} className={cn('rounded-full px-4 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', i.key === mode ? 'bg-card font-medium text-foreground shadow-[var(--shadow-sm)]' : 'text-muted-foreground hover:text-foreground')}>{i.label}</Link>
      ))}
    </nav>
  )
}
