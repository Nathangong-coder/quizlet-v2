'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { saveSetNote } from '@/actions/lessons'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { AddCard } from './AddCard'

const PAUSE_MS = 1000

/**
 * Notes beside a set: one page per set, saved as you type, yours alone. They
 * are ordinary study notes, so they are on /notes as well.
 */
export function NotesPanel({ setId, initial, className, rows = 12 }: { setId: string; initial: string; className?: string; rows?: number }) {
  const id = useId()
  const [body, setBody] = useState(initial)
  const [state, setState] = useState<'saved' | 'waiting' | 'saving' | 'error'>('saved')
  const [error, setError] = useState('')
  const [card, setCard] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const latest = useRef(initial)
  const stored = useRef(initial)
  const busy = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // One save at a time, always of the newest text, so a slow early save can
  // never land on top of a later one.
  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    if (busy.current) return
    busy.current = true
    while (latest.current !== stored.current) {
      const sending = latest.current
      setState('saving')
      const r = await saveSetNote(setId, sending, stored.current).catch(() => ({ success: false as const, error: 'Not saved. Check your connection.' }))
      if (!r.success) { busy.current = false; setError(r.error); setState('error'); return }
      stored.current = sending
    }
    busy.current = false
    setState('saved')
  }, [setId])

  // Leaving the page inside the app: save what the pause had not reached yet.
  useEffect(() => () => { void save() }, [save])
  // Closing the tab: the browser will not wait for a save, so ask.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (latest.current !== stored.current) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  function change(value: string) {
    setBody(value)
    latest.current = value
    setState('waiting')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, PAUSE_MS)
  }

  function makeCard() {
    const el = box.current
    setCard(el ? el.value.slice(el.selectionStart, el.selectionEnd).trim() : '')
  }

  return (
    <section className={cn('print:hidden', className)} aria-label="Your notes">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="label">Your notes</label>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {state === 'error' ? <button type="button" onClick={() => void save()} className="text-destructive underline underline-offset-2">{error} Try again</button> : state === 'saved' ? (body.trim() ? 'Saved' : '') : 'Saving…'}
        </span>
      </div>
      <Textarea ref={box} id={id} rows={rows} maxLength={50_000} value={body} onChange={(e) => change(e.target.value)} onBlur={() => void save()} placeholder="Put it in your own words. Only you can see this." style={{ minHeight: `${rows * 1.6}rem` }} className="resize-y bg-card leading-relaxed" />
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button size="sm" variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={makeCard}>Make a card</Button>
        <Link href="/notes" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">All your notes</Link>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">Select some of your notes first to use them as the answer.</p>
      {card !== null && <div className="mt-3"><AddCard setId={setId} answer={card} onDone={() => setCard(null)} /></div>}
    </section>
  )
}
