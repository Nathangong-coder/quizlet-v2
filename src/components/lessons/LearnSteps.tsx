'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Check, NotebookPen } from 'lucide-react'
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
import { PracticePanel } from './PracticePanel'
import { Recall } from './Recall'
import { SelectionBar, type Picked } from './SelectionBar'
import { useHighlights } from './useHighlights'
import { WarmUp } from './WarmUp'

type Focus = 'note' | 'ask' | 'card' | null

const LAST = 'Practice'

/**
 * A lesson one section at a time. It opens on a real question, each section
 * ends in its own flashcards, and the last step answers the question again and
 * hands over to the study tools.
 */
export function LearnSteps({ page, signedIn, start }: { page: LearnPage; signedIn: boolean; start: number }) {
  const { sections, lesson, set } = page
  const last = sections.length // the step after the sections
  const [step, setStep] = useState(Math.min(Math.max(start, 0), last))
  const [read, setRead] = useState<ReadonlySet<string>>(new Set(sections.filter((s) => s.read).map((s) => s.id)))
  const [open, setOpen] = useState<{ id: string; focus: Focus; key: number } | null>(null)
  const highlights = useHighlights(page.highlights)
  const [firstTry, setFirstTry] = useState(page.opener?.response ?? '')
  const [notes, setNotes] = useState(page.note !== '')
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
  const cards = section ? page.facts.filter((c) => c.sectionId === section.id) : []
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
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[12rem_minmax(0,1fr)_17rem]">
      <nav aria-label="Sections" className="lg:sticky lg:top-6 lg:self-start">
        <ol className="flex flex-wrap gap-1.5 lg:block lg:space-y-0.5">
          {[...sections.map((s) => ({ title: s.title, done: read.has(s.id) })), { title: LAST, done: false }].map((s, i) => (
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
        {step === 0 && page.opener && <WarmUp problem={page.opener} answer={firstTry} signedIn={signedIn} onAnswer={setFirstTry} />}
        <h2 ref={heading} tabIndex={-1} className="mb-5 font-heading text-2xl font-bold tracking-tight outline-none">{section ? section.title : LAST}</h2>
        {section ? (
          <div ref={text} key={section.id}>
            <Lecture blocks={lectures[step].blocks} asCards={cards.length > 0} placed={bySection[step]} active={opened ? opened.id : null} onOpen={show} />
          </div>
        ) : <Finish page={page} signedIn={signedIn} lectures={lectures} firstTry={firstTry} />}
        {section && <SelectionBar key={`bar-${section.id}`} root={text} signedIn={signedIn} signInHref={signInHref} onPick={onPick} />}
        {section && cards.length > 0 && <Recall key={`cards-${section.id}`} cards={cards} signedIn={signedIn} />}

        <div className="mt-10 flex items-center justify-between gap-4 border-t border-border pt-5">
          {step > 0 ? <Button variant="ghost" onClick={() => go(step - 1)}><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back</Button> : <span />}
          {section ? (
            <Button className="h-auto shrink whitespace-normal py-2" onClick={next}>{step + 1 === last ? LAST : `Next: ${sections[step + 1].title}`}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Button>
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
            {listed.length > 0 ? (
              <section aria-label="Your highlights">
                <h3 className="label mb-1.5">Your highlights</h3>
                <HighlightList items={listed} active={open?.id ?? null} onOpen={jump} />
              </section>
            ) : section && <p className="text-sm text-muted-foreground">Select any words to highlight them, add a note or ask about them.</p>}
            {notes
              ? <NotesPanel setId={set.id} initial={page.note} rows={8} />
              : <Button size="sm" variant="outline" onClick={() => setNotes(true)}><NotebookPen className="h-4 w-4" aria-hidden="true" />Take notes</Button>}
          </>
        ) : (
          <p className="text-sm text-muted-foreground"><Link href={signInHref} className="text-primary underline underline-offset-4">Sign in</Link> to highlight, ask questions, take notes and keep your place.</p>
        )}
      </div>
    </div>
  )
}

function Finish({ page, signedIn, lectures, firstTry }: { page: LearnPage; signedIn: boolean; lectures: ReturnType<typeof parseLecture>[]; firstTry: string }) {
  const { lesson, tryThese, opener, set, cards, deck, sections } = page
  const parts = lectures.map((l, i) => ({ title: sections[i].title, ...recap(l.blocks) }))
  const remember = parts.filter((p) => p.remember.length > 0)
  const details = parts.flatMap((p) => p.details)
  const ideas = lesson?.keyIdeas ?? []
  const wrote = firstTry.trim()
  const problems = opener ? [{ ...opener, response: wrote || opener.response }, ...tryThese] : tryThese
  return (
    <div className="space-y-12">
      {problems.length > 0 && (
        <section aria-label="Answer these">
          {opener && (
            <p className="mb-4 max-w-prose">The first question is the one you started with. {wrote ? 'Improve on your first try, then check it.' : 'Answer it before you look.'}</p>
          )}
          <ProblemSet problems={problems} signedIn={signedIn} isOwner={page.isOwner} setId={set.id} printable={false} short />
        </section>
      )}
      {deck ? (
        <section aria-label="Keep practicing">
          <h3 className="mb-4 font-heading text-xl font-bold tracking-tight">Keep practicing</h3>
          <PracticePanel setId={set.id} deck={deck} questions={cards} signedIn={signedIn} />
        </section>
      ) : cards > problems.length && <Link href={`/sets/${set.id}/problems`} className="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">Work all {cards} problems</Link>}
      {(remember.length > 0 || ideas.length > 0 || details.length > 0) && (
        <section aria-label="Look something up">
          <h3 className="mb-2 font-heading text-xl font-bold tracking-tight">Look something up</h3>
          <div className="max-w-prose divide-y divide-border border-y border-border">
            {remember.length > 0 ? remember.map((p) => <Fold key={p.title} title={p.title}><Lecture blocks={p.remember} /></Fold>)
              : ideas.length > 0 && <Fold title="Key ideas"><ul className="list-disc space-y-2 pl-5 marker:text-primary">{ideas.map((k) => <li key={k} className="pl-1 leading-relaxed">{k}</li>)}</ul></Fold>}
            {details.map((d) => <Fold key={d.title} title={d.title}><Lecture blocks={d.body} /></Fold>)}
          </div>
        </section>
      )}
    </div>
  )
}

function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer py-3 font-medium marker:text-muted-foreground"><span className="ml-1">{title}</span></summary>
      <div className="pb-4">{children}</div>
    </details>
  )
}
