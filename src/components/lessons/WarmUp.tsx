'use client'

import { useState } from 'react'
import { WriteAnswer } from '@/components/courses/WriteAnswer'
import { Button } from '@/components/ui/button'
import type { Problem } from '@/lib/courses/problems'

/**
 * The question the lesson is for, before the lesson. An attempt first, even a
 * wrong one, gives the reading something to land on. It comes back at the end.
 */
export function WarmUp({ problem, answer, signedIn, onAnswer }: { problem: Problem; answer: string; signedIn: boolean; onAnswer: (text: string) => void }) {
  const [writing, setWriting] = useState(answer !== '')
  return (
    <section aria-label="Try this first" className="mb-10 max-w-prose rounded-xl bg-accent/60 px-5 py-5">
      <p className="text-sm text-muted-foreground">By the end of this lesson you should be able to answer this one:</p>
      <p className="mt-2 text-xl font-semibold leading-snug">{problem.question}</p>
      {writing ? <WriteAnswer cardId={problem.cardId} initial={answer} label="Your first try" onChange={onAnswer} /> : (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          {signedIn && <Button size="sm" variant="outline" className="bg-card" onClick={() => setWriting(true)}>Try it now</Button>}
          <span className="text-sm text-muted-foreground">{signedIn ? 'A guess is fine. You will answer it again at the end.' : 'Say an answer out loud. You will see it again at the end.'}</span>
        </div>
      )}
    </section>
  )
}
