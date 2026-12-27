'use client'

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { CircleHelp, SquarePen, StickyNote } from 'lucide-react'
import { COLORS, MAX_QUOTE, type Color } from '@/lib/lessons/anchor'
import { cn } from '@/lib/utils'
import { MARK_COLORS } from './Lecture'

export interface Picked {
  start: number
  end: number
}

/** Where a browser selection falls in the section's text. Works from the spans
 *  the renderer stamped with offsets, so it does not matter what else is on the
 *  page or how the words were split up by bold text and earlier highlights. */
export function pickedIn(root: HTMLElement, range: Range): Picked | null {
  let start: number | null = null
  let end = 0
  for (const span of root.querySelectorAll<HTMLElement>('[data-o]')) {
    if (!range.intersectsNode(span)) continue
    const at = Number(span.dataset.o)
    const length = span.textContent?.length ?? 0
    const upTo = (node: Node, offset: number) => {
      const r = document.createRange()
      r.setStart(span, 0)
      r.setEnd(node, offset)
      return r.toString().length
    }
    const from = span.contains(range.startContainer) ? upTo(range.startContainer, range.startOffset) : 0
    const to = span.contains(range.endContainer) ? upTo(range.endContainer, range.endOffset) : length
    if (to <= from) continue
    start ??= at + from
    end = at + to
  }
  return start === null ? null : { start, end }
}


/** What to do with the words just selected. Floats by them on a computer, and
 *  sits at the bottom on a phone, clear of the phone's own menu. */
export function SelectionBar({ root, signedIn, signInHref, onPick }: {
  root: React.RefObject<HTMLElement | null>
  signedIn: boolean
  signInHref: string
  onPick: (picked: Picked, then: 'mark' | 'note' | 'ask' | 'card', color: Color) => void
}) {
  const [at, setAt] = useState<(Picked & { top: number; left: number }) | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    let down = false
    const read = () => {
      const sel = window.getSelection()
      const el = root.current
      if (down || !el || !sel || sel.isCollapsed || sel.rangeCount === 0) { if (!sel || sel.isCollapsed) setAt(null); return }
      const range = sel.getRangeAt(0)
      if (!range.intersectsNode(el)) { setAt(null); return }
      const picked = pickedIn(el, range)
      if (!picked) { setAt(null); return }
      const box = range.getBoundingClientRect()
      setAt({ ...picked, top: (box.top > 64 ? box.top - 52 : box.bottom + 8) + window.scrollY, left: Math.min(Math.max(box.left + box.width / 2, 190), window.innerWidth - 190) })
    }
    const soon = () => { clearTimeout(timer); timer = setTimeout(read, 120) }
    // While the mouse is still dragging, the words are still being chosen.
    const press = (e: PointerEvent) => { if (e.pointerType === 'mouse') down = true }
    const lift = () => { down = false; soon() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null) }
    document.addEventListener('selectionchange', soon)
    document.addEventListener('pointerdown', press)
    document.addEventListener('pointerup', lift)
    document.addEventListener('keydown', key)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', soon)
      document.removeEventListener('pointerdown', press)
      document.removeEventListener('pointerup', lift)
      document.removeEventListener('keydown', key)
    }
  }, [root])

  const pick = useCallback((then: 'mark' | 'note' | 'ask' | 'card', color: Color = 'yellow') => {
    if (!at) return
    onPick({ start: at.start, end: at.end }, then, color)
    window.getSelection()?.removeAllRanges()
    setAt(null)
  }, [at, onPick])

  if (!at) return null
  const long = at.end - at.start > MAX_QUOTE
  const item = 'inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium hover:bg-muted'
  return createPortal(
    <div
      role="toolbar" aria-label="Selected text"
      // Pressing a button must not clear the selection it is about.
      onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('a')) e.preventDefault(); e.stopPropagation() }}
      onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('a')) e.preventDefault() }}
      style={{ '--top': `${at.top}px`, '--left': `${at.left}px` } as React.CSSProperties}
      className={cn('z-50 flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md print:hidden', 'fixed inset-x-3 bottom-3 justify-center md:absolute md:inset-x-auto md:bottom-auto md:left-[var(--left)] md:top-[var(--top)] md:-translate-x-1/2')}
    >
      {!signedIn ? <p className="px-2 py-1.5 text-sm"><Link href={signInHref} className="text-primary underline underline-offset-4">Sign in</Link> to highlight and ask about this.</p>
        : long ? <p className="px-2 py-1.5 text-sm">That is a lot to highlight. Pick a shorter passage.</p> : (
          <>
            {COLORS.map((c) => (
              <button key={c} type="button" aria-label={`Highlight in ${c}`} title={`Highlight in ${c}`} onClick={() => pick('mark', c)} className="grid h-9 w-9 place-items-center rounded-md hover:bg-muted">
                <span className={cn('h-5 w-5 rounded-full border border-foreground/25', MARK_COLORS[c])} />
              </button>
            ))}
            <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
            <button type="button" className={item} onClick={() => pick('note')}><SquarePen className="h-4 w-4" aria-hidden="true" />Note</button>
            <button type="button" className={item} onClick={() => pick('ask')}><CircleHelp className="h-4 w-4" aria-hidden="true" />Ask</button>
            <button type="button" className={item} onClick={() => pick('card')}><StickyNote className="h-4 w-4" aria-hidden="true" />Card</button>
          </>
        )}
    </div>,
    document.body,
  )
}
