'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { editImportedCard } from '@/actions/courses'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { DIFFICULTIES, isDifficulty, QUESTION_TYPES } from '@/lib/courses/bank'
import type { Problem } from '@/lib/courses/problems'

const SELECT = 'rounded-[4px] border border-input bg-card px-2 py-1 text-xs'

/** Owner only: fix a draft answer or a label, and approve it. An import never
 *  writes over what is saved here. */
export function EditAnswer({ problem }: { problem: Problem }) {
  const labels = problem.labels!
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [answer, setAnswer] = useState(problem.answer)
  const [difficulty, setDifficulty] = useState(labels.difficulty)
  const [questionType, setQuestionType] = useState(labels.questionType)
  const [pending, start] = useTransition()

  function send(input: Omit<Parameters<typeof editImportedCard>[0], 'cardId'>, done: string) {
    start(async () => {
      const r = await editImportedCard({ cardId: problem.cardId, ...input }).catch(() => ({ success: false as const, error: 'Not saved. Check your connection.' }))
      if (!r.success) { toast.error(r.error); return }
      toast.success(done)
      setEditing(false)
      router.refresh()
    })
  }

  if (!editing) {
    return (
      <div className="mt-3 flex gap-3 border-t border-border pt-2 text-xs">
        <button type="button" className="text-primary underline-offset-4 hover:underline" onClick={() => setEditing(true)}>Edit answer</button>
        <button type="button" disabled={pending} className="text-primary underline-offset-4 hover:underline" onClick={() => send({ reviewed: !labels.reviewed }, labels.reviewed ? 'Back to draft' : 'Marked as reviewed')}>
          {labels.reviewed ? 'Mark as draft' : 'Mark as reviewed'}
        </button>
      </div>
    )
  }

  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      <Textarea aria-label="Answer" rows={6} value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Difficulty" className={SELECT} value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
          {DIFFICULTIES.map((d) => <option key={d}>{d}</option>)}
        </select>
        <select aria-label="Question type" className={SELECT} value={questionType} onChange={(e) => setQuestionType(e.target.value)}>
          {[...new Set([questionType, ...QUESTION_TYPES])].map((t) => <option key={t}>{t}</option>)}
        </select>
        <Button size="sm" disabled={pending || !answer.trim()} onClick={() => send({ answer, difficulty: isDifficulty(difficulty) ? difficulty : undefined, questionType, reviewed: true }, 'Saved and marked as reviewed')}>Save</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setAnswer(problem.answer); setEditing(false) }}>Cancel</Button>
      </div>
    </div>
  )
}
