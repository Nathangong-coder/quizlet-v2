'use client'

import { createContext, useContext, useId, useState } from 'react'
import { Check, TriangleAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cut, type Placed } from '@/lib/lessons/anchor'
import { isRight, parseLecture, parseNumber, type Block, type Leaf, type Note } from '@/lib/lessons/markup'
import { cn } from '@/lib/utils'
import { LiveModel } from './LiveModel'

interface Marks {
  placed: readonly Placed[]
  active: string | null
  open: (id: string) => void
}
const MarksContext = createContext<Marks>({ placed: [], active: null, open: () => {} })

export const MARK_COLORS: Record<string, string> = { yellow: 'bg-[#ffeb8a]', green: 'bg-[#bfeccf]', blue: 'bg-[#c4d8ff]', pink: 'bg-[#ffcfde]' }

/**
 * A lecture section's blocks. `placed` are the learner's highlights in it.
 * `asCards`: the section ends in flashcards, so its "remember" box waits for
 * the recap. Telling and then asking would test nothing. One the learner has
 * highlighted stays.
 */
export function Lecture({ blocks: all, asCards = false, placed = [], active = null, onOpen = () => {} }: { blocks: readonly Block[]; asCards?: boolean; placed?: readonly Placed[]; active?: string | null; onOpen?: (id: string) => void }) {
  const marked = (b: Block) => leavesOf([b]).some((l) => placed.some((m) => m.start < l.at + l.text.length && m.end > l.at))
  const blocks = asCards ? all.filter((b) => b.kind !== 'note' || b.note !== 'remember' || marked(b)) : all
  return (
    <MarksContext.Provider value={{ placed, active, open: onOpen }}>
      <Blocks blocks={blocks} className="text-[17px] leading-relaxed" />
    </MarksContext.Provider>
  )
}

/** Text with the same marks but nothing to interact with, such as an AI answer. */
export function PlainLecture({ text, className }: { text: string; className?: string }) {
  return <Blocks blocks={parseLecture(text).blocks} className={cn('space-y-2.5', className)} />
}

/**
 * One piece of text. Every span carries its offset (`data-o`), which is how a
 * selection becomes a highlight. `plain` is for text inside a control, where a
 * second clickable thing cannot go.
 */
function T({ leaf, plain = false }: { leaf: Leaf; plain?: boolean }) {
  const { placed, active, open } = useContext(MarksContext)
  const mine = placed.filter((m) => m.start < leaf.at + leaf.text.length && m.end > leaf.at)
  return cut(leaf.at, leaf.runs, mine).map(({ text, bold, at, mark }) => {
    const words = bold ? <strong className="font-semibold text-foreground">{text}</strong> : text
    if (!mark) return <span key={at} data-o={at}>{words}</span>
    const look = cn('rounded-[2px] py-0.5 text-foreground', MARK_COLORS[mark.color] ?? MARK_COLORS.yellow, active === mark.id && 'outline outline-2 outline-primary')
    if (plain) return <mark key={at} data-o={at} className={look}>{words}</mark>
    const first = at === Math.max(mark.start, leaf.at)
    return (
      <mark
        key={at} data-o={at} data-mark={mark.id} className={cn(look, 'cursor-pointer')}
        role="button" tabIndex={first ? 0 : -1}
        // A click that ends a drag is a new selection, not a press.
        onClick={() => { if (window.getSelection()?.isCollapsed ?? true) open(mark.id) }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(mark.id) } }}
      >{words}</mark>
    )
  })
}

function useMarked() {
  const { placed } = useContext(MarksContext)
  return (leaves: readonly Leaf[]) => leaves.some((l) => placed.some((m) => m.start < l.at + l.text.length && m.end > l.at))
}

function leavesOf(blocks: readonly Block[]): Leaf[] {
  return blocks.flatMap((b): Leaf[] => {
    if (b.kind === 'p' || b.kind === 'h' || b.kind === 'formula') return [b.text]
    if (b.kind === 'list') return b.items
    if (b.kind === 'table') return [...b.head, ...b.rows.flat()]
    if (b.kind === 'note' || b.kind === 'reveal' || b.kind === 'model') return leavesOf(b.body)
    return []
  })
}

function Blocks({ blocks, className }: { blocks: readonly Block[]; className?: string }) {
  return <div className={cn('space-y-5', className)}>{blocks.map((b, i) => <One key={i} block={b} />)}</div>
}

function One({ block: b }: { block: Block }) {
  switch (b.kind) {
    case 'p': return <p className="max-w-prose"><T leaf={b.text} /></p>
    case 'h': return <h3 className="max-w-prose pt-3 font-heading text-xl font-bold tracking-tight"><T leaf={b.text} /></h3>
    case 'formula': return <p className="metric max-w-prose rounded-lg bg-muted px-4 py-3 text-[15px] leading-relaxed"><T leaf={b.text} /></p>
    case 'list': {
      const List = b.ordered ? 'ol' : 'ul'
      return <List className={cn('max-w-prose space-y-2 pl-6 marker:text-primary', b.ordered ? 'list-decimal' : 'list-disc')}>{b.items.map((t) => <li key={t.at} className="pl-1"><T leaf={t} /></li>)}</List>
    }
    case 'table': return (
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-left text-[15px] leading-snug">
          <thead><tr>{b.head.map((h) => <th key={h.at} scope="col" className="border-b border-border bg-muted/60 px-3 py-2 align-bottom font-semibold"><T leaf={h} /></th>)}</tr></thead>
          <tbody>{b.rows.map((r) => <tr key={r[0].at} className="border-b border-border last:border-0">{r.map((c) => <td key={c.at} className="px-3 py-2 align-top tabular-nums"><T leaf={c} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    )
    case 'note': return b.note === 'detail' ? <Detail title={b.title} body={b.body} /> : <Box note={b.note} title={b.title} body={b.body} />
    case 'reveal': return <Reveal question={b.question} body={b.body} />
    case 'steps': return <Steps prompt={b.prompt} steps={b.steps} />
    case 'choice': return <Choice block={b} />
    case 'number': return <NumberCheck block={b} />
    case 'model': return <LiveModel name={b.model} start={b.start}><Blocks blocks={b.body} className="space-y-2.5 text-[15px]" /></LiveModel>
  }
}

function Box({ note, title, body }: { note: Exclude<Note, 'detail'>; title: Leaf | null; body: Block[] }) {
  // Something to say out loud is set as speech, not as another box.
  if (note === 'say') {
    return (
      <figure className="max-w-prose">
        <figcaption className="mb-2 font-medium">{title ? <T leaf={title} /> : 'Out loud, it sounds like this:'}</figcaption>
        <blockquote className="rounded-2xl rounded-tl-sm border border-border bg-card px-5 py-4"><Blocks blocks={body} className="space-y-2.5" /></blockquote>
      </figure>
    )
  }
  if (note === 'mistake') {
    return (
      <aside aria-label="Common mistake" className="grid max-w-prose grid-cols-[1.25rem_1fr] gap-x-3">
        <TriangleAlert className="mt-1 h-5 w-5 text-warning" aria-hidden="true" />
        <div>
          <p className="mb-1 font-semibold">{title ? <T leaf={title} /> : 'A common mistake'}</p>
          <Blocks blocks={body} className="space-y-2.5" />
        </div>
      </aside>
    )
  }
  return (
    <aside aria-label="Remember" className="max-w-prose rounded-lg bg-accent/60 px-5 py-4">
      {title && <p className="mb-1.5 font-semibold"><T leaf={title} /></p>}
      <Blocks blocks={body} className="space-y-2.5 text-base" />
    </aside>
  )
}

function Detail({ title, body }: { title: Leaf | null; body: Block[] }) {
  const marked = useMarked()
  return (
    <details open={marked(leavesOf(body)) || undefined} className="group max-w-prose border-y border-border [details+&]:-mt-5 [details+&]:border-t-0">
      <summary className="cursor-pointer py-3 text-base font-medium marker:text-muted-foreground"><span className="ml-1">{title ? <T leaf={title} plain /> : 'Good to know'}</span></summary>
      <div className="pb-4"><Blocks blocks={body} className="space-y-3 text-base" /></div>
    </details>
  )
}

function Reveal({ question, body }: { question: Leaf; body: Block[] }) {
  const marked = useMarked()
  const [asked, setAsked] = useState(false)
  const open = asked || marked(leavesOf(body))
  return (
    <section aria-label="Quick check" className="max-w-prose">
      <p className="text-lg font-semibold leading-snug"><T leaf={question} /></p>
      <div aria-live="polite">
        {open
          ? <div className="mt-3 rounded-lg bg-muted/70 px-4 py-3"><Blocks blocks={body} className="space-y-2.5 text-base" /></div>
          : <Button size="sm" variant="outline" className="mt-3" onClick={() => setAsked(true)}>Show answer</Button>}
      </div>
    </section>
  )
}

function Steps({ prompt, steps }: { prompt: Leaf; steps: Leaf[] }) {
  const marked = useMarked()
  const [asked, setAsked] = useState(0)
  const shown = Math.max(asked, steps.findLastIndex((s) => marked([s])) + 1)
  return (
    <section aria-label="Worked example" className="max-w-prose rounded-xl bg-muted/50 p-5">
      <p className="text-lg font-semibold leading-snug"><T leaf={prompt} /></p>
      <ol className="mt-3 space-y-2 text-base" aria-live="polite">
        {steps.slice(0, shown).map((s, i) => <li key={s.at} className="grid grid-cols-[1.5rem_1fr]"><span className="metric text-muted-foreground">{i + 1}</span><span><T leaf={s} /></span></li>)}
      </ol>
      {shown < steps.length && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setAsked(shown + 1)}>{shown === 0 ? 'Show the first step' : 'Next step'}</Button>
          {steps.length - shown > 1 && <Button size="sm" variant="ghost" onClick={() => setAsked(steps.length)}>Show it all</Button>}
          {shown === 0 && <span className="text-xs text-muted-foreground">Try it yourself first.</span>}
        </div>
      )}
    </section>
  )
}

function Choice({ block: { question, options, why } }: { block: Extract<Block, { kind: 'choice' }> }) {
  const [picked, setPicked] = useState<number | null>(null)
  const right = picked !== null && options[picked].right
  return (
    <section aria-label="Quick check" className="max-w-prose">
      <p className="text-lg font-semibold leading-snug"><T leaf={question} /></p>
      <div className="mt-3 space-y-2">
        {options.map((o, i) => {
          const tell = picked !== null && (o.right || i === picked)
          return (
            <button
              key={o.text.at} type="button" disabled={picked !== null} onClick={() => setPicked(i)}
              className={cn('flex w-full items-start gap-2.5 rounded-lg border bg-card px-4 py-2.5 text-left text-base', !tell && 'border-border', picked === null && 'hover:border-primary hover:bg-accent/50', picked !== null && !tell && 'text-muted-foreground', tell && (o.right ? 'border-success bg-success-subtle' : 'border-destructive bg-destructive-subtle'))}
            >
              <span className="min-w-0 flex-1"><T leaf={o.text} plain /></span>
              {tell && (o.right ? <Check className="mt-1 h-4 w-4 shrink-0 text-success" aria-label="Right answer" /> : <X className="mt-1 h-4 w-4 shrink-0 text-destructive" aria-label="Your answer, not right" />)}
            </button>
          )
        })}
      </div>
      <div aria-live="polite">
        {picked !== null && <p className="mt-3 text-base"><strong>{right ? 'Right.' : 'Not quite.'}</strong> {why && <T leaf={why} />}</p>}
      </div>
      {picked !== null && !right && <Button size="sm" variant="ghost" className="mt-2" onClick={() => setPicked(null)}>Try again</Button>}
    </section>
  )
}

function NumberCheck({ block }: { block: Extract<Block, { kind: 'number' }> }) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<'right' | 'wrong' | 'shown' | 'unclear' | null>(null)
  const done = result === 'right' || result === 'shown'
  const { answer, unit } = block
  const money = unit === '$'
  const n = answer.toLocaleString('en-US')
  const answerText = money ? `$${n}` : unit === '%' || unit === 'x' ? `${n}${unit}` : `${n}${unit && ` ${unit}`}`
  return (
    <section aria-label="Quick check" className="max-w-prose">
      <label htmlFor={id} className="text-lg font-semibold leading-snug"><T leaf={block.question} plain /></label>
      <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); setResult(parseNumber(typed) === null ? 'unclear' : isRight(typed, block) ? 'right' : 'wrong') }}>
        {money && <span className="text-base text-muted-foreground">$</span>}
        <Input id={id} inputMode="text" autoComplete="off" value={typed} disabled={done} onChange={(e) => { setTyped(e.target.value); setResult(null) }} className="w-32" />
        {unit && !money && <span className="text-base text-muted-foreground">{unit}</span>}
        {!done && <Button type="submit" size="sm" variant="outline" disabled={!typed.trim()}>Check</Button>}
        {!done && <Button size="sm" variant="ghost" onClick={() => setResult('shown')}>Show answer</Button>}
      </form>
      <div aria-live="polite" className="text-base">
        {result === 'unclear' && <p className="mt-2 text-destructive">Type a number, like 12.5</p>}
        {result === 'wrong' && <p className="mt-2 text-destructive">Not yet. Try again, or show the answer.</p>}
        {done && <p className="mt-3"><strong>{result === 'right' ? 'Right.' : `The answer is ${answerText}.`}</strong> {block.why && <T leaf={block.why} />}</p>}
      </div>
    </section>
  )
}
