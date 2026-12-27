// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GUIDE_LABEL } from '@/lib/courses/bank'
import type { Problem } from '@/lib/courses/problems'

const h = vi.hoisted(() => ({ recordReview: vi.fn(), start: vi.fn(), finish: vi.fn() }))
vi.mock('@/actions/confidence', () => ({ recordReview: h.recordReview }))
vi.mock('@/actions/study-session', () => ({ startStudySession: h.start, finishStudySession: h.finish }))
vi.mock('@/actions/courses', () => ({ saveCardResponse: vi.fn(), editImportedCard: vi.fn() }))
vi.mock('@/actions/lessons', () => ({ setCardLeftOut: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { ProblemSet } from '@/components/courses/ProblemSet'

const problem = (id: string, answerKind = 'answer'): Problem => ({
  cardId: id, setId: 's', question: `Question ${id}`, answer: `Reply ${id}`, media: [], parentQuestion: null, askedAt: [], otherWordings: [], last: null, response: '',
  labels: { externalId: id, parentExternalId: null, topic: 't', difficulty: 'Easy', questionType: 'Concept', core: false, answerKind, reviewed: false },
})
const show = (props: Partial<React.ComponentProps<typeof ProblemSet>> = {}) =>
  render(<ProblemSet problems={[problem('1'), problem('2')]} signedIn isOwner={false} setId="s" {...props} />)

beforeEach(() => {
  h.recordReview.mockResolvedValue({ newConfidence: 6 })
  h.start.mockResolvedValue({ success: true, data: { sessionId: 'sess' } })
  h.finish.mockResolvedValue({ success: true, data: { durationMs: 1 } })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('holds the answer back until asked, and only then lets you mark it', () => {
  show()
  expect(screen.queryByText('Draft')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull()
  fireEvent.click(screen.getAllByRole('button', { name: 'Show answer' })[0])
  expect(screen.getByText('Draft')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Got it' })).toHaveLength(1)
})

it('saves each mark to study memory in one session, and closes it at the end', async () => {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Show all answers' }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Got it' })[0])
  fireEvent.click(screen.getByRole('button', { name: 'Missed it' }))
  await waitFor(() => expect(h.finish).toHaveBeenCalledWith({ sessionId: 'sess' }))
  expect(h.start).toHaveBeenCalledTimes(1)
  expect(h.recordReview.mock.calls).toEqual([['1', true, { sessionId: 'sess' }], ['2', false, { sessionId: 'sess' }]])
})

it('takes the mark back if it was not saved', async () => {
  h.recordReview.mockRejectedValue(new Error('offline'))
  show()
  fireEvent.click(screen.getAllByRole('button', { name: 'Show answer' })[0])
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Got it' })).toBeInTheDocument())
})

it('writes nothing for a signed-out reader', () => {
  show({ signedIn: false })
  fireEvent.click(screen.getAllByRole('button', { name: 'Show answer' })[0])
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
  expect(h.start).not.toHaveBeenCalled()
  expect(h.recordReview).not.toHaveBeenCalled()
  expect(screen.queryByRole('textbox')).toBeNull()
})

it('gives a story question room to write and names the guide for what it is', () => {
  show({ problems: [problem('1', 'guide')] })
  expect(screen.getByLabelText('Your story')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Show what to cover' }))
  expect(screen.getByText(GUIDE_LABEL)).toBeInTheDocument()
})
