'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Check, Eye, EyeOff, Printer, X } from 'lucide-react'
import { recordReview } from '@/actions/confidence'
import { setCardLeftOut } from '@/actions/lessons'
import { finishStudySession, startStudySession } from '@/actions/study-session'
import { Button } from '@/components/ui/button'
import { GUIDE_LABEL } from '@/lib/courses/bank'
import { buildSections, type NumberedProblem, type Problem } from '@/lib/courses/problems'
import { cn } from '@/lib/utils'
import { EditAnswer } from './EditAnswer'
import { WriteAnswer } from './WriteAnswer'

/**
 * A page of problems: read, work it out, reveal, mark yourself.
 *
 * Marking is the same write Review makes (`recordReview`), so a problem worked
 * here moves confidence and due dates exactly as a flashcard does. Printing
 * gives the questions, then an answer key on its own page.
 */

type Mark = 'got' | 'missed'
type Show = 'all' | 'new' | 'missed'

export function ProblemSet({
  problems,
  signedIn,
  isOwner,
  setId,
  customize = false,
  printable = true,
  short = false,
}: {
  problems: Problem[]
  signedIn: boolean
  isOwner: boolean
  /** The set being worked, for the study session. Null for mixed practice, which spans sets. */
  setId: string | null
  /** Offer "Leave out". Only where the page also shows how to put it back. */
  customize?: boolean
  printable?: boolean
  /** A handful, in the order given: no difficulty headings, no toolbar. */
  short?: boolean
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(new Map())
  const [show, setShow] = useState<Show>('all')
  const [printKey, setPrintKey] = useState(true)
  const router = useRouter()

  // Numbered BEFORE filtering, so problem 12 is problem 12 in every view and
  // on paper.
  const sections = useMemo(() => buildSections(problems, short), [problems, short])
  const missedBefore = problems.filter((p) => p.last === 'missed').length
  const untried = problems.filter((p) => p.last === null).length
  const visible = sections
    .map((s) => ({ ...s, problems: s.problems.filter((p) => show === 'all' || (show === 'new' ? p.last === null : p.last === 'missed')) }))
    .filter((s) => s.problems.length > 0)
  const shown = visible.flatMap((s) => s.problems)
  const allOpen = shown.length > 0 && shown.every((p) => open.has(p.cardId))
  const got = [...marks.values()].filter((m) => m === 'got').length

  // --- the study session: opened on the first mark, closed when all are marked
  const sessionRef = useRef<Promise<string | null> | null>(null)
  const closedRef = useRef(false)

  function studySession(): Promise<string | null> {
    if (setId === null) return Promise.resolve(null)
    sessionRef.current ??= startStudySession({ setId, kind: 'confidence', itemCount: problems.length })
      .then((r) => (r.success ? r.data.sessionId : null))
      .catch(() => null)
    return sessionRef.current
  }

  async function mark(cardId: string, value: Mark) {
    const next = new Map(marks).set(cardId, value)
    setMarks(next)
    if (!signedIn) return
    // No latency is sent. Every problem is on screen at once, so there is no
    // honest moment to start this one's clock.
    try {
      const sessionId = await studySession()
      await recordReview(cardId, value === 'got', { sessionId: sessionId ?? undefined })
      if (sessionId && next.size === problems.length && !closedRef.current) {
        closedRef.current = true
        await finishStudySession({ sessionId })
      }
    } catch {
      // Put the buttons back: a mark on screen that was never saved is a lie.
      setMarks((m) => { const copy = new Map(m); copy.delete(cardId); return copy })
      toast.error('That mark was not saved. Try again.')
    }
  }

  async function leaveOut(cardId: string) {
    const r = await setCardLeftOut(cardId, true).catch(() => ({ success: false as const, error: 'Not saved. Check your connection.' }))
    if (!r.success) { toast.error(r.error); return }
    toast.success('Left out of your problems, flashcards and quizzes')
    router.refresh()
  }

  function toggle(cardId: string) {
    setOpen((o) => { const copy = new Set(o); if (!copy.delete(cardId)) copy.add(cardId); return copy })
  }

  function redo(cardId: string) {
    setMarks((m) => { const copy = new Map(m); copy.delete(cardId); return copy })
    setOpen((o) => { const copy = new Set(o); copy.delete(cardId); return copy })
  }

  return (
    <div>
      {!short && <div className="sticky top-0 z-10 -mx-4 mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-background/95 px-4 py-2.5 text-sm backdrop-blur print:hidden">
        <span className="font-medium" aria-live="polite">
          <span className="metric">{marks.size}</span> of <span className="metric">{problems.length}</span> marked
          {marks.size > 0 && <span className="text-muted-foreground"> · {got} right</span>}
        </span>
        {signedIn && (missedBefore > 0 || (untried > 0 && untried < problems.length)) && (
          <div className="flex gap-1" role="group" aria-label="Which problems to show">
            <FilterButton on={show === 'all'} onClick={() => setShow('all')}>All</FilterButton>
            {untried > 0 && <FilterButton on={show === 'new'} onClick={() => setShow('new')}>Not tried ({untried})</FilterButton>}
            {missedBefore > 0 && <FilterButton on={show === 'missed'} onClick={() => setShow('missed')}>Missed ({missedBefore})</FilterButton>}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(allOpen ? new Set() : new Set(shown.map((p) => p.cardId)))}>
            {allOpen ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            {allOpen ? 'Hide all answers' : 'Show all answers'}
          </Button>
          {printable && <><label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={printKey} onChange={(e) => setPrintKey(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
            Print answer key
          </label>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print
          </Button></>}
        </div>
      </div>}

      {visible.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No problems here.</p>}

      {visible.map((s) => (
        <section key={s.key} className="mb-10" aria-label={s.title ?? 'Problems'}>
          {s.title && (
            <h2 className="mb-2 flex items-baseline gap-3 font-heading text-xl font-bold">
              {s.title}
              <span className="text-xs font-normal text-muted-foreground">{s.problems.length}</span>
            </h2>
          )}
          <ol>
            {s.problems.map((p) => (
              <ProblemItem
                key={p.cardId}
                problem={p}
                open={open.has(p.cardId)}
                mark={marks.get(p.cardId) ?? null}
                signedIn={signedIn}
                isOwner={isOwner}
                onToggle={() => toggle(p.cardId)}
                onMark={(m) => mark(p.cardId, m)}
                onRedo={() => redo(p.cardId)}
                onLeaveOut={customize && !p.mine ? () => leaveOut(p.cardId) : undefined}
              />
            ))}
          </ol>
        </section>
      ))}

      {printable && printKey && (
        <section className="hidden break-before-page print:block" aria-hidden="true">
          <h2 className="mb-4 font-heading text-2xl font-bold">Answer key</h2>
          <ol className="space-y-3 text-sm">
            {shown.map((p) => (
              <li key={p.cardId} className="grid grid-cols-[2.5rem_1fr] break-inside-avoid">
                <span className="font-semibold">{p.number}</span>
                <span className="whitespace-pre-line">
                  {p.labels?.answerKind === 'guide' && <em>{GUIDE_LABEL}: </em>}
                  {p.answer}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}

function FilterButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'border-primary bg-accent font-medium text-accent-foreground' : 'border-border text-muted-foreground hover:bg-muted')}>
      {children}
    </button>
  )
}

function ProblemItem({
  problem: p,
  open,
  mark,
  signedIn,
  isOwner,
  onToggle,
  onMark,
  onRedo,
  onLeaveOut,
}: {
  problem: NumberedProblem
  open: boolean
  mark: Mark | null
  signedIn: boolean
  isOwner: boolean
  onToggle: () => void
  onMark: (m: Mark) => void
  onRedo: () => void
  onLeaveOut?: () => void
}) {
  const [writing, setWriting] = useState(p.response !== '')
  const guide = p.labels?.answerKind === 'guide'
  // "Story" problems are the learner's to answer: the box is always there.
  const showBox = signedIn && (guide || writing)

  return (
    <li id={`p-${p.number}`} className={cn('scroll-mt-20 border-t border-border py-5 break-inside-avoid print:py-3', p.isSub && 'ml-6 sm:ml-10')}>
      <div className="grid grid-cols-[2.25rem_1fr] gap-x-2">
        <span className="metric pt-0.5 font-semibold text-muted-foreground">{p.number}</span>
        <div className="min-w-0">
          {!p.isSub && p.parentQuestion && (
            <p className="mb-1 text-xs text-muted-foreground">Sub-question of: {p.parentQuestion}</p>
          )}
          <p className="max-w-prose whitespace-pre-line text-[17px] font-medium leading-relaxed">{p.question}</p>
          <Media problem={p} side="term" />
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground print:hidden">
            {p.labels && <span>{p.labels.questionType}</span>}
            {p.labels?.core && <span className="rounded bg-accent px-1.5 py-0.5 font-medium text-accent-foreground" title="One of the questions to learn first">Learn first</span>}
            {!mark && p.last && <span>{p.last === 'got' ? 'Right last time' : 'Missed last time'}</span>}
          </div>

          <div className="print:hidden">
            {showBox && <WriteAnswer cardId={p.cardId} initial={p.response} label={guide ? 'Your story' : 'Your answer'} />}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" variant={open ? 'ghost' : 'outline'} aria-expanded={open} onClick={onToggle}>
                {open ? 'Hide' : guide ? 'Show what to cover' : 'Show answer'}
              </Button>
              {!showBox && signedIn && !open && (
                <Button size="sm" variant="ghost" onClick={() => setWriting(true)}>Write an answer</Button>
              )}
              {onLeaveOut && <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={onLeaveOut}>Leave out</Button>}
              {p.mine && <Link href={`/sets/${p.setId}/edit`} className="px-2 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Edit your cards</Link>}
            </div>

            {open && (
              <div className="mt-3 max-w-prose rounded-lg bg-muted/70 px-4 py-3">
                <p className="label mb-1.5 flex items-center gap-2">
                  {guide ? GUIDE_LABEL : 'Answer'}
                  {p.labels && (
                    <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-medium normal-case tracking-normal', p.labels.reviewed ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-warning')}>
                      {p.labels.reviewed ? 'Reviewed' : 'Draft'}
                    </span>
                  )}
                </p>
                <p className="whitespace-pre-line leading-relaxed">{p.answer}</p>
                <Media problem={p} side="definition" />
                {(p.askedAt.length > 0 || p.otherWordings.length > 0) && (
                  <details className="mt-3 text-xs text-muted-foreground">
                    <summary className="cursor-pointer select-none hover:text-foreground">
                      {[p.otherWordings.length > 0 && 'Other ways it is asked', p.askedAt.length > 0 && 'Asked at'].filter(Boolean).join(' · ')}
                    </summary>
                    {p.otherWordings.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4">{p.otherWordings.map((w) => <li key={w}>{w}</li>)}</ul>}
                    {p.askedAt.length > 0 && <p className="mt-2">Reported at {p.askedAt.join('; ')}.</p>}
                  </details>
                )}
                {isOwner && p.labels && <EditAnswer problem={p} />}
              </div>
            )}

            {open && (
              <div className="mt-3 flex items-center gap-2 text-sm">
                {mark === null ? (
                  <>
                    <Button size="sm" variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive-subtle" onClick={() => onMark('missed')}>
                      <X className="h-4 w-4" aria-hidden="true" />Missed it
                    </Button>
                    <Button size="sm" className="bg-success text-success-foreground hover:bg-success/90" onClick={() => onMark('got')}>
                      <Check className="h-4 w-4" aria-hidden="true" />Got it
                    </Button>
                  </>
                ) : (
                  <>
                    <span className={cn('inline-flex items-center gap-1 font-medium', mark === 'got' ? 'text-success' : 'text-destructive')}>
                      {mark === 'got' ? <Check className="h-4 w-4" aria-hidden="true" /> : <X className="h-4 w-4" aria-hidden="true" />}
                      {mark === 'got' ? 'Got it' : 'Missed it'}
                    </span>
                    <Button size="sm" variant="ghost" onClick={onRedo}>Try it again</Button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </li>
  )
}

function Media({ problem, side }: { problem: Problem; side: 'term' | 'definition' }) {
  const items = problem.media.filter((m) => m.side === side)
  if (items.length === 0) return null
  return (
    <div className="mt-3 space-y-2">
      {items.map((m) => {
        const src = `/api/assets/${m.assetId}`
        // eslint-disable-next-line @next/next/no-img-element -- owner-checked bytes from our own route
        if (m.type === 'image') return <img key={m.assetId} src={src} alt={m.text ?? ''} className="max-h-80 rounded-lg border border-border" />
        if (m.type === 'video') return <video key={m.assetId} src={src} controls className="max-h-80 rounded-lg border border-border print:hidden" />
        return <a key={m.assetId} href={src} className="block text-sm text-primary underline underline-offset-4">{m.text || 'Attached file'}</a>
      })}
    </div>
  )
}
