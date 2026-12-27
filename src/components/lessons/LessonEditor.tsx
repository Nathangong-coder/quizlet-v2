'use client'

import { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { saveLesson } from '@/actions/lessons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { LessonEditPage } from '@/lib/lessons/load'
import { parseLecture } from '@/lib/lessons/markup'
import { MODELS } from '@/lib/lessons/models'
import { MAX_SECTIONS, notesToSections, type Section } from '@/lib/lessons/sections'
import { Lecture } from './Lecture'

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
              <Body draft={d} n={i + 1} onChange={(body) => set(i, { body })} />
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

const BLOCKS: { label: string; text: string }[] = [
  { label: 'Subheading', text: '### A subheading' },
  { label: 'Table', text: '| Term | Meaning |\n| First | What it means |\n| Second | What it means |' },
  { label: 'Formula', text: '= Result = this + that' },
  { label: 'What to remember', text: ':::remember\n- The first thing to keep\n- The second thing\n:::' },
  { label: 'Small detail', text: ':::detail A detail people miss\nExplain it here.\n:::' },
  { label: 'Common mistake', text: ':::mistake\nWhat people get wrong, and why.\n:::' },
  { label: 'How to say it', text: ':::say\n"A short answer you could give out loud."\n:::' },
  { label: 'Question with a hidden answer', text: ':::reveal Your question?\nThe answer.\n:::' },
  { label: 'Worked steps', text: ':::steps The problem to solve.\nThe first step.\nThe second step.\n:::' },
  { label: 'Multiple choice', text: ':::choice Your question?\n- A wrong answer\n* The right answer\n- Another wrong answer\n> Why the right answer is right.\n:::' },
  { label: 'Number to work out', text: ':::number What is 25% of 200?\nanswer 50\n> 200 x 25% = 50.\n:::' },
]

/** The section's text, with ready-made blocks to insert and a preview. */
function Body({ draft, n, onChange }: { draft: Draft; n: number; onChange: (body: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null)
  // Where the owner last was in the text. A box nobody has clicked in reports 0.
  const cursor = useRef<number | null>(null)
  const [preview, setPreview] = useState(false)

  function insert(text: string) {
    const at = cursor.current ?? draft.body.length
    const before = draft.body.slice(0, at).trimEnd()
    const after = draft.body.slice(at).trimStart()
    onChange([before, text, after].filter(Boolean).join('\n\n'))
    // Select what was added, so it can be typed over.
    const start = before ? before.length + 2 : 0
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(start, start + text.length) })
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`body-${draft.key}`} className="label mr-auto">Text</label>
        {!preview && (
          <select value="" aria-label={`Insert into section ${n}`} className="h-8 rounded-[4px] border border-input bg-card px-2 text-sm" onChange={(e) => insert(e.target.value)}>
            <option value="">Insert…</option>
            {BLOCKS.map((b) => <option key={b.label} value={b.text}>{b.label}</option>)}
            <optgroup label="Live model">
              {Object.entries(MODELS).map(([key, m]) => <option key={key} value={`:::model ${key}\nWhat to try with it.\n:::`}>{m.title}</option>)}
            </optgroup>
          </select>
        )}
        <Button size="sm" variant="outline" aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? 'Keep writing' : 'Preview'}</Button>
      </div>
      {preview
        ? <div className="rounded-lg border border-border bg-background p-4"><Preview body={draft.body} /></div>
        : <Textarea id={`body-${draft.key}`} ref={box} rows={10} maxLength={12_000} value={draft.body} onChange={(e) => onChange(e.target.value)} onSelect={(e) => { cursor.current = e.currentTarget.selectionEnd }} />}
      <p className="text-xs text-muted-foreground">Leave a blank line between paragraphs. Start a line with - for a bullet. Put ** around words to make them bold.</p>
    </div>
  )
}

function Preview({ body }: { body: string }) {
  const { blocks } = useMemo(() => parseLecture(body), [body])
  return blocks.length > 0 ? <Lecture blocks={blocks} /> : <p className="text-sm text-muted-foreground">Nothing written yet.</p>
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
