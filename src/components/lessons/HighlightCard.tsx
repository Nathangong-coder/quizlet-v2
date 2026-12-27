'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { ArrowUp, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { COLORS } from '@/lib/lessons/anchor'
import type { MyHighlight } from '@/lib/lessons/load'
import { cn } from '@/lib/utils'
import { AddCard } from './AddCard'
import { MARK_COLORS, PlainLecture } from './Lecture'
import type { Highlights, Problem } from './useHighlights'

const STARTERS = ['Explain this more simply', 'Give me an example with numbers', 'How does this come up in an interview?']

/** One highlight: its color, your note, and what you asked about it. */
export function HighlightCard({ highlight: h, all, setId, focus, onClose }: { highlight: MyHighlight; all: Highlights; setId: string; focus: 'note' | 'ask' | 'card' | null; onClose: () => void }) {
  const id = useId()
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState<string | null>(null)
  const [error, setError] = useState<Problem | null>(null)
  const [card, setCard] = useState<{ question: string; answer: string } | null>(focus === 'card' ? { question: '', answer: h.quote } : null)

  async function ask(q: string) {
    if (!q.trim() || asking !== null) return
    setAsking(q)
    setError(null)
    const problem = await all.ask(h.id, q)
    setAsking(null)
    if (problem) { setError(problem); setQuestion(q) } else setQuestion('')
  }

  return (
    <section aria-label="Your highlight" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} className="fixed inset-x-0 bottom-0 z-40 max-h-[75dvh] overflow-y-auto rounded-t-2xl border border-border bg-card p-4 shadow-md lg:static lg:max-h-none lg:overflow-visible lg:rounded-xl lg:shadow-none">
      <div className="mb-2 flex items-center gap-0.5">
        {COLORS.map((c) => (
          <button key={c} type="button" aria-label={`Change to ${c}`} aria-pressed={h.color === c} onClick={() => void all.recolor(h.id, c)} className="grid h-8 w-8 place-items-center rounded-md hover:bg-muted">
            <span className={cn('h-4.5 w-4.5 rounded-full border border-foreground/25', MARK_COLORS[c], h.color === c && 'outline outline-2 outline-offset-1 outline-primary')} />
          </button>
        ))}
        <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label="Remove highlight" title="Remove highlight" onClick={() => { void all.remove(h.id); onClose() }}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
        <Button size="icon-sm" variant="ghost" aria-label="Close" onClick={onClose}><X className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
      <blockquote className="line-clamp-4 whitespace-pre-line border-l-4 border-border pl-3 text-sm leading-relaxed">{h.quote}</blockquote>

      <div className="mt-4">
        <div className="mb-1 flex items-baseline justify-between"><label htmlFor={`${id}-n`} className="label">Your note</label><span className="text-xs text-muted-foreground" aria-live="polite">{all.unsaved[h.id] === 'failed' ? <button type="button" onClick={() => void all.saveNote(h.id)} className="text-destructive underline underline-offset-2">Not saved. Try again</button> : all.unsaved[h.id] ? 'Saving…' : h.note ? 'Saved' : ''}</span></div>
        <Textarea id={`${id}-n`} autoFocus={focus === 'note'} rows={3} maxLength={5000} value={h.note} onChange={(e) => all.write(h.id, e.target.value)} onBlur={() => void all.saveNote(h.id)} className="bg-card" />
      </div>

      <div className="mt-4">
        <p className="label mb-1.5">Ask about it</p>
        {h.answers.length > 0 && (
          <ol className="mb-3 space-y-4">
            {h.answers.map((a) => (
              <li key={a.id} className="text-sm leading-relaxed">
                <p className="font-semibold">{a.question}</p>
                <PlainLecture text={a.answer} className="mt-1 text-sm" />
                <div className="mt-1 flex gap-3 text-xs text-muted-foreground">
                  <button type="button" className="hover:text-foreground hover:underline" onClick={() => setCard({ question: a.question, answer: a.answer })}>Make a card</button>
                  <button type="button" className="hover:text-foreground hover:underline" onClick={() => void all.forget(h.id, a.id)}>Delete</button>
                </div>
              </li>
            ))}
          </ol>
        )}
        <div aria-live="polite">{asking !== null && <p className="mb-3 text-sm"><span className="font-semibold">{asking}</span><br /><span className="text-muted-foreground">Thinking…</span></p>}</div>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void ask(question) }}>
          <Textarea aria-label="Your question" autoFocus={focus === 'ask'} rows={1} maxLength={1000} value={question} disabled={asking !== null} placeholder="What don't you get?" onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(question) } }} className="min-h-9 flex-1 resize-none bg-card" />
          <Button type="submit" size="icon" aria-label="Ask" disabled={!question.trim() || asking !== null}><ArrowUp className="h-4 w-4" aria-hidden="true" /></Button>
        </form>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error.text}{error.fix?.href && <> <Link href={error.fix.href} className="text-primary underline underline-offset-4">{error.fix.label}</Link></>}</p>}
        {h.answers.length === 0 && asking === null && (
          <div className="mt-2 flex flex-wrap gap-1.5">{STARTERS.map((s) => <button key={s} type="button" onClick={() => void ask(s)} className="rounded-full border border-border px-3 py-1 text-left text-xs hover:border-primary hover:bg-accent">{s}</button>)}</div>
        )}
        <p className="mt-2 text-xs text-muted-foreground">Answers come from AI and can be wrong. Check anything you plan to say.</p>
      </div>

      <div className="mt-4">
        {card ? <AddCard key={card.question} setId={setId} question={card.question} answer={card.answer} onDone={() => setCard(null)} />
          : <Button size="sm" variant="outline" onClick={() => setCard({ question: '', answer: h.quote })}>Make a card</Button>}
      </div>
    </section>
  )
}
