'use client'

import { useId, useState } from 'react'
import { saveCardResponse } from '@/actions/courses'
import { Textarea } from '@/components/ui/textarea'

/** The learner's own words for one card, saved when they leave the box. */
export function WriteAnswer({ cardId, initial, label, onChange }: { cardId: string; initial: string; label: string; onChange?: (body: string) => void }) {
  const id = useId()
  const [body, setBody] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle')
  const [error, setError] = useState('')

  async function save() {
    if (body === saved || state === 'saving') return
    const sending = body
    setState('saving')
    const r = await saveCardResponse({ cardId, body: sending }).catch(() => ({ success: false as const, error: 'Not saved. Check your connection.' }))
    if (r.success) { setSaved(sending); setState('idle') }
    else { setError(r.error); setState('error') }
  }

  return (
    <div className="mt-3 max-w-prose">
      <label htmlFor={id} className="label">{label}</label>
      <Textarea id={id} className="mt-1" rows={3} maxLength={20_000} value={body} onChange={(e) => { setBody(e.target.value); onChange?.(e.target.value) }} onBlur={save} placeholder="Only you can see this." />
      <p className="mt-1 h-4 text-xs text-muted-foreground" aria-live="polite">
        {state === 'saving' ? 'Saving…' : state === 'error' ? <span className="text-destructive">{error}</span> : body !== saved ? 'Not saved yet' : saved ? 'Saved' : ''}
      </p>
    </div>
  )
}
