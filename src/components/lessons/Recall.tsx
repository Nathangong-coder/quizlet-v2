'use client'

import { useRef, useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { recordReview } from '@/actions/confidence'
import { Button } from '@/components/ui/button'
import type { FactCard } from '@/lib/lessons/load'

/**
 * The section's own flashcards, answered on the spot. One you miss comes back
 * until you get it. Marks count exactly as they do in Review, and only the
 * first try at each card is recorded: getting it seconds later is not evidence.
 */
export function Recall({ cards, signedIn }: { cards: readonly FactCard[]; signedIn: boolean }) {
  const [queue, setQueue] = useState<readonly FactCard[]>(cards)
  const [open, setOpen] = useState(false)
  const [missed, setMissed] = useState<ReadonlySet<string>>(new Set())
  const recorded = useRef(new Set<string>())
  const flip = useRef<HTMLButtonElement>(null)
  const card = queue[0]
  const done = cards.length - new Set(queue.map((c) => c.id)).size

  function mark(knew: boolean) {
    const { id } = card
    if (!knew) setMissed((m) => new Set(m).add(id))
    setQueue(([first, ...rest]) => (knew ? rest : [...rest, first]))
    setOpen(false)
    flip.current?.focus({ preventScroll: true })
    if (!signedIn || recorded.current.has(id)) return
    recorded.current.add(id)
    recordReview(id, knew).catch(() => { recorded.current.delete(id); toast.error('That answer was not saved.') })
  }

  if (!card) {
    const first = cards.length - missed.size
    return (
      <section aria-label="Cards for this part" className="mt-12 flex max-w-prose flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-success-subtle px-5 py-4">
        <Check className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
        <p className="flex-1 font-medium" role="status">{missed.size === 0 ? `You knew ${cards.length === 1 ? 'it' : `all ${cards.length}`}.` : `You knew ${first} of ${cards.length} first time, and you have the rest now.`}</p>
        <Button size="sm" variant="ghost" onClick={() => { setQueue(cards); setMissed(new Set()) }}><RotateCcw className="h-4 w-4" aria-hidden="true" />Go again</Button>
      </section>
    )
  }
  return (
    <section aria-label="Cards for this part" className="mt-12 max-w-prose">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h3 className="font-heading text-xl font-bold tracking-tight">Before you move on</h3>
        <span className="text-sm text-muted-foreground tabular-nums">{done + 1} of {cards.length}</span>
      </div>
      <div className="rounded-xl border border-border bg-card shadow-[var(--shadow-sm)]">
        <button ref={flip} type="button" onClick={() => setOpen(true)} aria-expanded={open} className="flex min-h-44 w-full flex-col items-center justify-center gap-3 rounded-xl px-6 py-7 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className={open ? 'text-base text-muted-foreground' : 'text-xl font-semibold leading-snug'}>{card.front}</span>
          <span aria-live="polite" className={open ? 'text-xl font-semibold leading-snug' : 'text-sm text-muted-foreground'}>{open ? card.back : 'Say the answer, then tap to check'}</span>
        </button>
        <div className="grid min-h-16 grid-cols-2 gap-3 border-t border-border p-3">
          {open ? (
            <>
              <Button variant="outline" onClick={() => mark(false)}>Not yet</Button>
              <Button onClick={() => mark(true)}>Knew it</Button>
            </>
          ) : <Button variant="outline" className="col-span-2" onClick={() => setOpen(true)}>Show answer</Button>}
        </div>
      </div>
    </section>
  )
}
