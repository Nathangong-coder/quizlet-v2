'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { addHighlight, askAboutHighlight, deleteHighlight, deleteHighlightAnswer, updateHighlight } from '@/actions/highlights'
import type { Color } from '@/lib/lessons/anchor'
import type { MyHighlight } from '@/lib/lessons/load'
import type { ActionResult } from '@/types/action'

const OFFLINE = { success: false as const, error: 'Not saved. Check your connection.' }
const PAUSE_MS = 700

/** The learner's highlights in one lesson. Marks appear at once and are saved
 *  behind; a mark that could not be saved is taken away again, with a reason. */
export interface Problem { text: string; fix?: { label: string; href?: string } }

export function useHighlights(initial: MyHighlight[]) {
  const [list, setList] = useState(initial)
  const [unsaved, setUnsaved] = useState<Readonly<Record<string, 'saving' | 'failed' | null>>>({})
  // Later changes to a highlight wait for the ones before it, so a note can be
  // written before the highlight itself has reached the server.
  const queue = useRef(new Map<string, Promise<unknown>>())
  const typed = useRef(new Map<string, { note: string; timer?: ReturnType<typeof setTimeout> }>())

  const after = useCallback(<T,>(id: string, run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> => {
    const next = (queue.current.get(id) ?? Promise.resolve()).then(run).catch(() => OFFLINE)
    queue.current.set(id, next)
    return next
  }, [])

  const patch = (id: string, change: Partial<MyHighlight>) => setList((l) => l.map((h) => (h.id === id ? { ...h, ...change } : h)))

  const saveNote = useCallback(async (id: string) => {
    const waiting = typed.current.get(id)
    if (!waiting) return
    clearTimeout(waiting.timer)
    typed.current.delete(id)
    const r = await after(id, () => updateHighlight(id, { note: waiting.note }))
    // Something newer may have been typed while this was on its way.
    if (typed.current.has(id)) return
    setUnsaved((u) => ({ ...u, [id]: r.success ? null : 'failed' }))
    if (r.success) return
    // Kept, so the next try (or leaving the page) sends it again.
    typed.current.set(id, { note: waiting.note })
    toast.error(r.error)
  }, [after])

  useEffect(() => {
    const waiting = typed.current
    const warn = (e: BeforeUnloadEvent) => { if (waiting.size > 0) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      for (const id of [...waiting.keys()]) void saveNote(id)
    }
  }, [saveNote])

  return {
    list,
    unsaved,
    add(h: Omit<MyHighlight, 'id' | 'note' | 'answers' | 'color'> & { sectionId: string; color: Color }): string {
      const id = crypto.randomUUID()
      setList((l) => [...l, { ...h, id, note: '', answers: [] }])
      void after(id, () => addHighlight({ id, sectionId: h.sectionId, start: h.start, quote: h.quote, color: h.color })).then((r) => {
        if (r.success) return
        setList((l) => l.filter((x) => x.id !== id))
        toast.error(r.error)
      })
      return id
    },
    async recolor(id: string, color: Color) {
      const was = list.find((h) => h.id === id)?.color
      patch(id, { color })
      const r = await after(id, () => updateHighlight(id, { color }))
      if (!r.success) { patch(id, { color: was }); toast.error(r.error) }
    },
    write(id: string, note: string) {
      patch(id, { note })
      setUnsaved((u) => ({ ...u, [id]: 'saving' }))
      const before = typed.current.get(id)
      if (before) clearTimeout(before.timer)
      typed.current.set(id, { note, timer: setTimeout(() => void saveNote(id), PAUSE_MS) })
    },
    saveNote,
    async remove(id: string) {
      const at = list.findIndex((h) => h.id === id)
      const was = list[at]
      if (!was) return
      const pending = typed.current.get(id)
      if (pending) { clearTimeout(pending.timer); typed.current.delete(id) }
      setList((l) => l.filter((h) => h.id !== id))
      const r = await after(id, () => deleteHighlight(id))
      if (!r.success) { setList((l) => [...l.slice(0, at), was, ...l.slice(at)]); toast.error(r.error) }
    },
    async ask(id: string, question: string): Promise<Problem | null> {
      const r = await after(id, () => askAboutHighlight(id, question))
      if (!r.success) return { text: r.error, fix: r.detail?.fix }
      setList((l) => l.map((h) => (h.id === id ? { ...h, answers: [...h.answers, r.data] } : h)))
      return null
    },
    async forget(id: string, answerId: string) {
      const r = await after(id, () => deleteHighlightAnswer(answerId))
      if (!r.success) { toast.error(r.error); return }
      setList((l) => l.map((h) => (h.id === id ? { ...h, answers: h.answers.filter((a) => a.id !== answerId) } : h)))
    },
  }
}
export type Highlights = ReturnType<typeof useHighlights>
