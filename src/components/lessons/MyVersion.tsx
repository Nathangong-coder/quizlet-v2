'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { setCardLeftOut } from '@/actions/lessons'
import { Button } from '@/components/ui/button'
import { AddCard } from './AddCard'

/** The foot of a problem set: add your own cards, and bring back ones you left out. */
export function MyVersion({ setId, leftOut }: { setId: string; leftOut: { cardId: string; question: string }[] }) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)

  async function putBack(cardId: string) {
    const r = await setCardLeftOut(cardId, false).catch(() => ({ success: false as const, error: 'Not saved. Check your connection.' }))
    if (!r.success) { toast.error(r.error); return }
    router.refresh()
  }

  return (
    <section className="mb-10 space-y-4 print:hidden" aria-label="Make this set yours">
      {adding ? <AddCard setId={setId} onDone={() => setAdding(false)} /> : (
        <Button variant="outline" size="sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Add your own card</Button>
      )}
      {leftOut.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{leftOut.length} {leftOut.length === 1 ? 'problem' : 'problems'} you left out</summary>
          <ul className="mt-2 divide-y divide-border rounded-lg border border-border bg-card">
            {leftOut.map((c) => (
              <li key={c.cardId} className="flex items-start justify-between gap-4 px-4 py-2.5">
                <span className="line-clamp-2">{c.question}</span>
                <Button size="sm" variant="ghost" onClick={() => putBack(c.cardId)}>Put back</Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
