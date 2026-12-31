import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import type { Deck } from '@/lib/lessons/load'
import { cn } from '@/lib/utils'

/**
 * How to study a lesson: short facts first, then the questions as they are
 * really asked. The same two groups at the end of a lesson and on its set.
 */
export function PracticePanel({ setId, deck, questions, signedIn }: { setId: string; deck: Deck; questions: number; signedIn: boolean }) {
  const facts = `/sets/${deck.setId}`
  const asked = `/sets/${setId}`
  return (
    <div className="grid overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2">
      <Group
        title="Key facts" about={`${deck.cards} short cards. Definitions, rules and small sums, until they are automatic.`}
        main={signedIn ? { label: 'Review the cards', href: `${facts}/review` } : { label: 'Open the cards', href: facts }}
        more={[
          ...(deck.match ? [{ label: 'Match', href: `${facts}/match` }] : []),
          ...(signedIn ? [{ label: 'Quiz', href: `${facts}/quiz` }, { label: 'See all', href: facts }] : []),
        ]}
      />
      {questions > 0 && (
        <Group
          title="Interview questions" about={`${questions} ${questions === 1 ? 'question' : 'questions'}, worded as they are asked. Answer out loud or in writing.`}
          main={{ label: 'Work the problem set', href: `${asked}/problems` }}
          more={[...(signedIn ? [{ label: 'Review', href: `${asked}/review` }, { label: 'Quiz', href: `${asked}/quiz` }] : []), { label: 'Games', href: `${asked}/games` }, { label: 'Study guide', href: `${asked}/guide` }]}
          className="border-t border-border sm:border-l sm:border-t-0"
        />
      )}
    </div>
  )
}

interface Action { label: string; href: string }

function Group({ title, about, main, more, className }: { title: string; about: string; main: Action; more: Action[]; className?: string }) {
  return (
    <section aria-label={title} className={cn('flex flex-col p-5', className)}>
      <h3 className="font-heading text-lg font-bold">{title}</h3>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">{about}</p>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <Link href={main.href} className={cn(buttonVariants(), 'mr-1.5')}>{main.label}</Link>
        {more.map((m) => <Link key={m.href} href={m.href} aria-label={`${m.label}: ${title}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>{m.label}</Link>)}
      </div>
    </section>
  )
}
