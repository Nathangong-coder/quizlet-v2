'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { toast } from 'sonner'
import { markSectionRead } from '@/actions/lessons'
import { ProblemSet } from '@/components/courses/ProblemSet'
import { Button, buttonVariants } from '@/components/ui/button'
import { locate, makeAnchor, wholeWords, type Color, type Placed } from '@/lib/lessons/anchor'
import type { LearnPage, MyHighlight } from '@/lib/lessons/load'
import { parseLecture, recap } from '@/lib/lessons/markup'
import { cn } from '@/lib/utils'
import { HighlightCard } from './HighlightCard'
import { HighlightList } from './HighlightList'
import { Lecture } from './Lecture'
import { NotesPanel } from './NotesPanel'
import { SelectionBar, type Picked } from './SelectionBar'
import { useHighlights } from './useHighlights'

type Focus = 'note' | 'ask' | 'card' | null

/** A lesson one section at a time: read, mark, ask, and finish with a recap and
 *  a few problems. */
export function LearnSteps({ page, signedIn, start }: { page: LearnPage; signedIn: boolean; start: number }) {
  const { sections, lesson, set } = page
  const last = sections.length // the step after the sections
  const [step, setStep] = useState(Math.min(Math.max(start, 0), last))
  const [read, setRead] = useState<ReadonlySet<string>>(new Set(sections.filter((s) => s.read).map((s) => s.id)))
  const [open, setOpen] = useState<{ id: string; focus: Focus; key: number } | null>(null)
  const highlights = useHighlights(page.highlights)
  const heading = useRef<HTMLHeadingElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const moved = useRef(false)

  const lectures = useMemo(() => sections.map((s) => parseLecture(s.body, s)), [sections])
  // Where each highlight sits today, by section. One that cannot be found is
  // still listed, just not on the page.
  const { bySection, listed } = useMemo(() => {
    const bySection: Placed[][] = sections.map(() => [])
    const listed: { highlight: MyHighlight; step: number; at: number; lost: boolean }[] = []
    for (const h of highlights.list) {
      const i = sections.findIndex((s) => s.id === h.sectionId)
      const at = i < 0 ? null : locate(lectures[i].text, h)
      if (at !== null) bySection[i].push({ id: h.id, color: h.color, start: at, end: at + h.quote.length })
      listed.push({ highlight: h, step: i < 0 ? Infinity : i, at: at ?? Infinity, lost: at === null })
    }
    listed.sort((a, b) => a.step - b.step || a.at - b.at)
    return { bySection, listed }
  }, [highlights.list, sections, lectures])

  useEffect(() => {
    if (!moved.current) return
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [step])

  function go(to: number) {
    moved.current = true
    setStep(to)
    setOpen(null)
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

  const show = useCallback((id: string, focus: Focus = null) => setOpen((o) => ({ id, focus, key: (o?.key ?? 0) + 1 })), [])

  /** Open a highlight from the list: go to its section and bring it into view. */
  function jump(id: string) {
    const item = listed.find((l) => l.highlight.id === id)
    show(id)
    if (!item || item.lost) return
    if (item.step !== step) { moved.current = false; setStep(item.step); window.history.replaceState(null, '', `?step=${item.step + 1}`) }
    // After the section has been drawn.
    setTimeout(() => {
      const mark = document.querySelector(`[data-mark="${CSS.escape(id)}"]`)
      mark?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }, 60)
  }

  const section = sections[step]
  const onPick = useCallback((picked: Picked, then: 'mark' | 'note' | 'ask' | 'card', color: Color) => {
    const anchor = makeAnchor(lectures[step].text, ...wholeWords(lectures[step].text, picked.start, picked.end))
    if (!anchor) return
    // The same words again means "that highlight", not a second one on top.
    const same = bySection[step].find((m) => m.start === anchor.start && m.end === anchor.start + anchor.quote.length)
    if (same) {
      if (then === 'mark') void highlights.recolor(same.id, color)
      show(same.id, then === 'mark' ? null : then)
      return
    }
    const id = highlights.add({ ...anchor, sectionId: sections[step].id, color })
    if (then !== 'mark') show(id, then)
    else setOpen(null)
  }, [bySection, highlights, lectures, sections, show, step])

  const opened = open && highlights.list.find((h) => h.id === open.id)
  const signInHref = `/login?callbackUrl=${encodeURIComponent(`/sets/${set.id}/learn?step=${step + 1}`)}`
  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[12rem_minmax(0,1fr)_19rem]">
      <nav aria-label="Sections" className="lg:sticky lg:top-6 lg:self-start">
        <ol className="flex flex-wrap gap-1.5 lg:block lg:space-y-0.5">
          {[...sections.map((s) => ({ title: s.title, done: read.has(s.id) })), { title: 'Recap and try it', done: false }].map((s, i) => (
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
        <h2 ref={heading} tabIndex={-1} className="mb-5 font-heading text-2xl font-bold tracking-tight outline-none">{section ? section.title : 'Recap and try it'}</h2>
        {section ? (
          <div ref={text} key={section.id}>
            <Lecture blocks={lectures[step].blocks} placed={bySection[step]} active={opened ? opened.id : null} onOpen={show} />
          </div>
        ) : <Finish page={page} signedIn={signedIn} lectures={lectures} />}
        {section && <SelectionBar key={`bar-${section.id}`} root={text} signedIn={signedIn} signInHref={signInHref} onPick={onPick} />}

        <div className="mt-10 flex items-center justify-between gap-4 border-t border-border pt-5">
          {step > 0 ? <Button variant="ghost" onClick={() => go(step - 1)}><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back</Button> : <span />}
          {section ? (
            <Button className="h-auto shrink whitespace-normal py-2" onClick={next}>{step + 1 === last ? 'Recap and try it' : sections[step + 1].title}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Button>
          ) : lesson?.next ? (
            <Link href={`/sets/${lesson.next.setId}/learn`} className={cn(buttonVariants(), 'h-auto shrink whitespace-normal py-2')}>Next: {lesson.next.title}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Link>
          ) : (
            <Link href={lesson ? `/courses/${lesson.courseId}` : `/sets/${set.id}`} className={cn(buttonVariants())}>Done</Link>
          )}
        </div>
      </div>

      <div className="space-y-7 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto lg:px-1 print:hidden">
        {signedIn ? (
          <>
            {opened && open && <HighlightCard key={open.key} highlight={opened} all={highlights} setId={set.id} focus={open.focus} onClose={() => setOpen(null)} />}
            <section aria-label="Your highlights">
              <h3 className="label mb-1.5">Your highlights</h3>
              {listed.length > 0 ? <HighlightList items={listed} active={open?.id ?? null} onOpen={jump} /> : <p className="text-sm text-muted-foreground">Select any words in the lesson to highlight them, add a note or ask about them.</p>}
            </section>
            <NotesPanel setId={set.id} initial={page.note} rows={8} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground"><Link href={signInHref} className="text-primary underline underline-offset-4">Sign in</Link> to highlight, ask questions, take notes and keep your place.</p>
        )}
      </div>
    </div>
  )
}

function Finish({ page, signedIn, lectures }: { page: LearnPage; signedIn: boolean; lectures: ReturnType<typeof parseLecture>[] }) {
  const { lesson, tryThese, set, cards, sections } = page
  const parts = lectures.map((l, i) => ({ title: sections[i].title, ...recap(l.blocks) }))
  const remember = parts.filter((p) => p.remember.length > 0)
  const details = parts.flatMap((p) => p.details)
  return (
    <div className="space-y-10">
      {remember.length > 0 ? (
        <section aria-label="What to remember" className="space-y-5">
          <h3 className="font-heading text-xl font-bold tracking-tight">What to remember</h3>
          {remember.map((p) => (
            <div key={p.title}><p className="mb-1.5 font-semibold">{p.title}</p><Lecture blocks={p.remember} /></div>
          ))}
        </section>
      ) : lesson && lesson.keyIdeas.length > 0 && (
        <section aria-label="Key ideas" className="max-w-prose rounded-xl border border-border bg-card p-5">
          <h3 className="label mb-2.5">Key ideas</h3>
          <ul className="list-disc space-y-2 pl-5 marker:text-primary">{lesson.keyIdeas.map((k) => <li key={k} className="pl-1 leading-relaxed">{k}</li>)}</ul>
        </section>
      )}
      {details.length > 0 && (
        <section aria-label="Finer points">
          <h3 className="mb-3 font-heading text-xl font-bold tracking-tight">Finer points</h3>
          <div className="space-y-2">{details.map((d) => (
            <details key={d.title} className="max-w-prose rounded-lg border border-border bg-card">
              <summary className="cursor-pointer px-4 py-2.5 font-medium marker:text-muted-foreground"><span className="ml-1">{d.title}</span></summary>
              <div className="border-t border-border px-4 py-3"><Lecture blocks={d.body} /></div>
            </details>
          ))}</div>
        </section>
      )}
      {tryThese.length > 0 && (
        <section aria-label="Try it">
          <h3 className="mb-3 font-heading text-xl font-bold tracking-tight">Try it</h3>
          <ProblemSet problems={tryThese} signedIn={signedIn} isOwner={page.isOwner} setId={set.id} printable={false} />
          {cards > tryThese.length && <Link href={`/sets/${set.id}/problems`} className="mt-4 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">Work all {cards} problems</Link>}
        </section>
      )}
    </div>
  )
}
