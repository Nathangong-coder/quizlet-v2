'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { saveLesson } from '@/actions/lessons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { LessonEditPage } from '@/lib/lessons/load'
import { MAX_SECTIONS, notesToSections, type Section } from '@/lib/lessons/sections'

interface Draft {
  key: number
  id?: string
  title: string
  body: string
  prompt: string
  steps: string
  question: string
  answer: string
}

function toDraft(s: Section & { id?: string }, key: number): Draft {
  return { key, id: s.id, title: s.title, body: s.body, prompt: s.example?.prompt ?? '', steps: s.example?.steps.join('\n') ?? '', question: s.check?.question ?? '', answer: s.check?.answer ?? '' }
}

/** What is wrong with a draft, in words, or null. Checked here because "half an
 *  example" would otherwise be dropped or refused without saying which part. */
function problemWith(d: Draft): string | null {
  const steps = d.steps.trim() !== ''
  if (!d.title.trim()) return 'needs a title'
  if ((d.prompt.trim() !== '') !== steps) return steps ? 'has example steps but no example' : 'has an example but no steps'
  if ((d.question.trim() !== '') !== (d.answer.trim() !== '')) return d.question.trim() ? 'has a check question but no answer' : 'has a check answer but no question'
  if (!d.body.trim() && !steps) return 'needs some text or a worked example'
  return null
}

function fromDraft(d: Draft): Section & { id?: string } {
  return {
    id: d.id, title: d.title, body: d.body,
    example: d.prompt.trim() ? { prompt: d.prompt, steps: d.steps.split('\n').map((s) => s.trim()).filter(Boolean) } : null,
    check: d.question.trim() ? { question: d.question, answer: d.answer } : null,
  }
}

/** The owner writes a set's lesson, or starts one from their notes. */
export function LessonEditor({ page }: { page: LessonEditPage }) {
  const router = useRouter()
  const [drafts, setDrafts] = useState<Draft[]>(() => page.sections.map(toDraft))
  const [nextKey, setNextKey] = useState(page.sections.length)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function add(sections: Section[]) {
    const room = MAX_SECTIONS - drafts.length
    if (sections.length > room) { toast.error(`A lesson can have up to ${MAX_SECTIONS} sections. This would make ${drafts.length + sections.length}.`); return false }
    setDrafts([...drafts, ...sections.map((s, i) => toDraft(s, nextKey + i))])
    setNextKey(nextKey + sections.length)
    return true
  }
  const set = (i: number, patch: Partial<Draft>) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  function move(i: number, by: -1 | 1) {
    const copy = [...drafts]
    ;[copy[i], copy[i + by]] = [copy[i + by], copy[i]]
    setDrafts(copy)
  }

  async function save() {
    const bad = drafts.findIndex((d) => problemWith(d))
    if (bad >= 0) { setError(`Section ${bad + 1} ${problemWith(drafts[bad])}.`); return }
    setBusy(true)
    setError('')
    const r = await saveLesson(page.set.id, drafts.map(fromDraft)).catch(() => ({ success: false as const, error: 'Not saved. Check your connection.' }))
    setBusy(false)
    if (!r.success) { setError(r.error); return }
    toast.success('Lesson saved')
    router.push(drafts.length > 0 ? `/sets/${page.set.id}/learn` : `/sets/${page.set.id}`)
  }

  return (
    <div className="space-y-6">
      {page.notes.length > 0 && (
        <label className="block text-sm">
          <span className="label mb-1.5 block">Bring in one of your notes</span>
          <select value="" className="h-9 w-full max-w-md rounded-[4px] border border-input bg-card px-2" onChange={(e) => {
            const note = page.notes.find((n) => n.id === e.target.value)
            if (!note) return
            const made = notesToSections(note.body)
            if (add(made)) toast.success(`Added ${made.length} ${made.length === 1 ? 'section' : 'sections'} from “${note.title}”`)
          }}>
            <option value="">Choose a note…</option>
            {page.notes.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
          </select>
          <span className="mt-1 block text-xs text-muted-foreground">Each part of the note becomes a section. Start a line with # to name a section. The note itself does not change.</span>
        </label>
      )}

      {drafts.length === 0 && <p className="text-sm text-muted-foreground">No sections yet. Two or three short ones are enough for most sets.</p>}

      <ol className="space-y-5">
        {drafts.map((d, i) => (
          <li key={d.key} className="rounded-xl border border-border bg-card p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-1">
              <h2 className="mr-auto text-sm font-semibold">Section {i + 1}</h2>
              <Button size="icon-sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move section ${i + 1} up`}><ArrowUp className="h-4 w-4" aria-hidden="true" /></Button>
              <Button size="icon-sm" variant="ghost" disabled={i === drafts.length - 1} onClick={() => move(i, 1)} aria-label={`Move section ${i + 1} down`}><ArrowDown className="h-4 w-4" aria-hidden="true" /></Button>
              <Button size="icon-sm" variant="ghost" onClick={() => setDrafts(drafts.filter((_, j) => j !== i))} aria-label={`Remove section ${i + 1}`}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
            </div>
            <div className="space-y-4">
              <Field label="Title"><Input value={d.title} maxLength={160} onChange={(e) => set(i, { title: e.target.value })} /></Field>
              <Field label="Text" hint="Leave a blank line between paragraphs. Start a line with - for a bullet."><Textarea rows={6} maxLength={12_000} value={d.body} onChange={(e) => set(i, { body: e.target.value })} /></Field>
              <details open={d.prompt !== '' || d.steps !== '' || undefined}>
                <summary className="cursor-pointer text-sm font-medium">Worked example</summary>
                <div className="mt-3 space-y-4">
                  <Field label="Example"><Textarea rows={2} maxLength={1000} value={d.prompt} onChange={(e) => set(i, { prompt: e.target.value })} /></Field>
                  <Field label="Steps, one per line"><Textarea rows={4} value={d.steps} onChange={(e) => set(i, { steps: e.target.value })} /></Field>
                </div>
              </details>
              <details open={d.question !== '' || d.answer !== '' || undefined}>
                <summary className="cursor-pointer text-sm font-medium">Quick check</summary>
                <div className="mt-3 space-y-4">
                  <Field label="Question"><Textarea rows={2} maxLength={1000} value={d.question} onChange={(e) => set(i, { question: e.target.value })} /></Field>
                  <Field label="Answer"><Textarea rows={2} maxLength={3000} value={d.answer} onChange={(e) => set(i, { answer: e.target.value })} /></Field>
                </div>
              </details>
            </div>
          </li>
        ))}
      </ol>

      {drafts.length < MAX_SECTIONS && <Button variant="outline" onClick={() => add([{ title: '', body: '' }])}><Plus className="h-4 w-4" aria-hidden="true" />Add a section</Button>}

      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-border bg-background py-4">
        <Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save lesson'}</Button>
        <Button variant="ghost" disabled={busy} onClick={() => router.back()}>Cancel</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label mb-1 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}
