'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { addLearnerCard } from '@/actions/lessons'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

/** Add your own card beside a set. Only you see it. */
export function AddCard({ setId, question = '', answer = '', onDone }: { setId: string; question?: string; answer?: string; onDone: () => void }) {
  const id = useId()
  const router = useRouter()
  const [q, setQ] = useState(question)
  const [a, setA] = useState(answer)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setBusy(true)
    setError('')
    const r = await addLearnerCard({ setId, question: q, answer: a }).catch(() => ({ success: false as const, error: 'Not saved. Check your connection.' }))
    setBusy(false)
    if (!r.success) { setError(r.error); return }
    toast.success('Card added to your cards', { action: { label: 'See them', onClick: () => router.push(`/sets/${r.data.ownSetId}`) } })
    router.refresh()
    onDone()
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div>
        <label htmlFor={`${id}-q`} className="label">Question</label>
        <Textarea id={`${id}-q`} autoFocus rows={2} maxLength={5000} value={q} onChange={(e) => setQ(e.target.value)} className="mt-1" />
      </div>
      <div>
        <label htmlFor={`${id}-a`} className="label">Answer</label>
        <Textarea id={`${id}-a`} rows={3} maxLength={10_000} value={a} onChange={(e) => setA(e.target.value)} className="mt-1" />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={busy || !q.trim() || !a.trim()} onClick={save}>{busy ? 'Adding…' : 'Add card'}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDone}>Cancel</Button>
      </div>
    </div>
  )
}
