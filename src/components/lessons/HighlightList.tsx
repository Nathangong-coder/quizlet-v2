'use client'

import type { MyHighlight } from '@/lib/lessons/load'
import { cn } from '@/lib/utils'
import { MARK_COLORS } from './Lecture'

/** The learner's highlights, in reading order. Choosing one opens it. */
export function HighlightList({ items, active, onOpen }: { items: readonly { highlight: MyHighlight; lost: boolean }[]; active: string | null; onOpen: (id: string) => void }) {
  return (
    <ul className="space-y-1">
      {items.map(({ highlight: h, lost }) => (
        <li key={h.id}>
          <button type="button" aria-current={active === h.id || undefined} onClick={() => onOpen(h.id)} className={cn('flex w-full gap-2.5 rounded-md p-2 text-left text-sm leading-snug hover:bg-muted', active === h.id && 'bg-accent')}>
            <span aria-hidden="true" className={cn('w-1.5 shrink-0 rounded-full', MARK_COLORS[h.color] ?? MARK_COLORS.yellow)} />
            <span className="min-w-0">
              <span className="line-clamp-2">{h.quote}</span>
              {h.note && <span className="mt-0.5 line-clamp-2 text-muted-foreground">{h.note}</span>}
              {(h.answers.length > 0 || lost) && <span className="mt-0.5 block text-xs text-muted-foreground">{[h.answers.length > 0 && `${h.answers.length} ${h.answers.length === 1 ? 'question' : 'questions'}`, lost && 'No longer in the lesson'].filter(Boolean).join(' · ')}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
