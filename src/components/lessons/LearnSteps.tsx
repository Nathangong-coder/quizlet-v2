'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { toast } from 'sonner'
import { markSectionRead } from '@/actions/lessons'
import { ProblemSet } from '@/components/courses/ProblemSet'
import { Button, buttonVariants } from '@/components/ui/button'
import type { LearnPage } from '@/lib/lessons/load'
import type { Section } from '@/lib/lessons/sections'
import { cn } from '@/lib/utils'
import { LessonText } from './LessonText'
import { NotesPanel } from './NotesPanel'

/** A lesson one section at a time, with notes beside it and problems at the end. */
export function LearnSteps({ page, signedIn, start }: { page: LearnPage; signedIn: boolean; start: number }) {
  const { sections, lesson, set } = page
  const last = sections.length // the step after the sections
  const [step, setStep] = useState(Math.min(Math.max(start, 0), last))
  const [read, setRead] = useState<ReadonlySet<string>>(new Set(sections.filter((s) => s.read).map((s) => s.id)))
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  useEffect(() => {
    if (!moved.current) return
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [step])

  function go(to: number) {
    moved.current = true
    setStep(to)
    window.history.replaceState(null, '', `?step=${to + 1}`)
  }

  async function next() {
    const s = sections[step]
    go(step + 1)
    if (!signedIn || read.has(s.id)) return
    setRead((r) => new Set(r).add(s.id))
    const saved = await markSectionRead(s.id).then((r) => r.success, () => false)
    if (saved) return
    setRead((r) => { const copy = new Set(r); copy.delete(s.id); return copy })
    toast.error('Your place in this lesson was not saved.')
  }

  const section = sections[step]
  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[13rem_minmax(0,1fr)_17rem]">
      <nav aria-label="Sections" className="lg:sticky lg:top-6 lg:self-start">
        <ol className="flex flex-wrap gap-1.5 lg:block lg:space-y-0.5">
          {[...sections.map((s) => ({ title: s.title, done: read.has(s.id) })), { title: 'Try it', done: false }].map((s, i) => (
            <li key={i}>
              <button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => go(i)} className={cn('flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left text-sm', i === step ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
                <span className="metric mt-px w-4 shrink-0">{s.done ? <Check className="mt-0.5 h-4 w-4 text-success" aria-label="Done" /> : i + 1}</span>
                <span className="sr-only sm:not-sr-only">{s.title}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="min-w-0">
        <h2 ref={heading} tabIndex={-1} className="mb-4 font-heading text-2xl font-bold tracking-tight outline-none">{section ? section.title : 'Try it'}</h2>
        {section ? <SectionBody key={section.id} section={section} /> : <Finish page={page} signedIn={signedIn} />}

        <div className="mt-10 flex items-center justify-between gap-4 border-t border-border pt-5">
          {step > 0 ? <Button variant="ghost" onClick={() => go(step - 1)}><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back</Button> : <span />}
          {section ? (
            <Button onClick={next}>{step + 1 === last ? 'Try some problems' : 'Next section'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Button>
          ) : lesson?.next ? (
            <Link href={`/sets/${lesson.next.setId}/learn`} className={cn(buttonVariants(), 'h-auto whitespace-normal py-2')}>Next: {lesson.next.title}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Link>
          ) : (
            <Link href={lesson ? `/courses/${lesson.courseId}` : `/sets/${set.id}`} className={cn(buttonVariants())}>Done</Link>
          )}
        </div>
      </div>

      <div className="lg:sticky lg:top-6 lg:self-start">
        {signedIn ? <NotesPanel setId={set.id} initial={page.note} /> : (
          <p className="text-sm text-muted-foreground"><Link href={`/login?callbackUrl=${encodeURIComponent(`/sets/${set.id}/learn`)}`} className="text-primary underline underline-offset-4">Sign in</Link> to take notes and keep your place.</p>
        )}
      </div>
    </div>
  )
}

function SectionBody({ section }: { section: Section }) {
  const [shown, setShown] = useState(0)
  const [answer, setAnswer] = useState(false)
  const { example, check } = section
  return (
    <div className="space-y-8">
      {section.body && <LessonText body={section.body} />}

      {example && (
        <section aria-label="Worked example" className="max-w-prose rounded-xl border border-border bg-card p-5">
          <h3 className="label mb-2">Worked example</h3>
          <p className="font-medium leading-relaxed">{example.prompt}</p>
          <ol className="mt-3 space-y-2" aria-live="polite">
            {example.steps.slice(0, shown).map((s, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_1fr] leading-relaxed"><span className="metric text-muted-foreground">{i + 1}</span><span>{s}</span></li>
            ))}
          </ol>
          {shown < example.steps.length && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setShown(shown + 1)}>{shown === 0 ? 'Show the first step' : 'Next step'}</Button>
              {example.steps.length - shown > 1 && <Button size="sm" variant="ghost" onClick={() => setShown(example.steps.length)}>Show it all</Button>}
              {shown === 0 && <span className="text-xs text-muted-foreground">Try it yourself first.</span>}
            </div>
          )}
        </section>
      )}

      {check && (
        <section aria-label="Quick check" className="max-w-prose">
          <h3 className="label mb-2">Quick check</h3>
          <p className="font-medium leading-relaxed">{check.question}</p>
          {answer
            ? <p className="mt-3 rounded-r-lg border-l-[3px] border-primary/60 bg-muted/50 py-3 pl-4 pr-3 leading-relaxed">{check.answer}</p>
            : <Button size="sm" variant="outline" className="mt-3" onClick={() => setAnswer(true)}>Show answer</Button>}
        </section>
      )}
    </div>
  )
}

function Finish({ page, signedIn }: { page: LearnPage; signedIn: boolean }) {
  const { lesson, tryThese, set, cards } = page
  return (
    <div className="space-y-8">
      {lesson && lesson.keyIdeas.length > 0 && (
        <section aria-label="Key ideas" className="max-w-prose rounded-xl border border-border bg-card p-5">
          <h3 className="label mb-2.5">Key ideas</h3>
          <ul className="list-disc space-y-2 pl-5 marker:text-primary">{lesson.keyIdeas.map((k) => <li key={k} className="pl-1 leading-relaxed">{k}</li>)}</ul>
        </section>
      )}
      {tryThese.length > 0 && <ProblemSet problems={tryThese} signedIn={signedIn} isOwner={page.isOwner} setId={set.id} printable={false} />}
      {cards > tryThese.length && <Link href={`/sets/${set.id}/problems`} className="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">Work all {cards} problems</Link>}
    </div>
  )
}
