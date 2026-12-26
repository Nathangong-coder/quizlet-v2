// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LearnPage } from '@/lib/lessons/load'

const h = vi.hoisted(() => ({ note: vi.fn(), read: vi.fn(), card: vi.fn(), save: vi.fn() }))
vi.mock('@/actions/lessons', () => ({ saveSetNote: h.note, markSectionRead: h.read, addLearnerCard: h.card, saveLesson: h.save, setCardLeftOut: vi.fn() }))
vi.mock('@/actions/confidence', () => ({ recordReview: vi.fn() }))
vi.mock('@/actions/study-session', () => ({ startStudySession: vi.fn(), finishStudySession: vi.fn() }))
vi.mock('@/actions/courses', () => ({ saveCardResponse: vi.fn(), editImportedCard: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), back: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { LearnSteps } from '@/components/lessons/LearnSteps'
import { LessonEditor } from '@/components/lessons/LessonEditor'
import { NotesPanel } from '@/components/lessons/NotesPanel'

const page: LearnPage = {
  set: { id: 's', title: 'Set' }, isOwner: false, tryThese: [], cards: 0, note: '', lesson: null,
  sections: [
    { id: '1', read: false, title: 'First', body: 'Body one', example: { prompt: 'Try', steps: ['step a', 'step b'] }, check: { question: 'Why?', answer: 'Because' } },
    { id: '2', read: false, title: 'Second', body: 'Body two', example: null, check: null },
  ],
}

beforeEach(() => { h.note.mockResolvedValue({ success: true }); h.read.mockResolvedValue({ success: true }); window.scrollTo = vi.fn() as never })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks() })

it('shows one section at a time and holds back the steps and the answer', async () => {
  render(<LearnSteps page={page} signedIn start={0} />)
  expect(screen.queryByText('Body two')).toBeNull()
  expect(screen.queryByText('step a')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show the first step' }))
  expect(screen.getByText('step a')).toBeInTheDocument()
  expect(screen.queryByText('step b')).toBeNull()
  expect(screen.queryByText('Because')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Next section' }))
  expect(screen.getByText('Body two')).toBeInTheDocument()
  await waitFor(() => expect(h.read).toHaveBeenCalledWith('1'))
})

it('takes no notes and records nothing for a signed-out reader', () => {
  render(<LearnSteps page={page} signedIn={false} start={0} />)
  fireEvent.click(screen.getByRole('button', { name: 'Next section' }))
  expect(h.read).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Your notes')).toBeNull()
})

it('saves notes after a pause, one save at a time, each on top of the last', async () => {
  vi.useFakeTimers()
  let finish: (v: unknown) => void = () => {}
  h.note.mockImplementationOnce(() => new Promise((r) => { finish = r }))
  render(<NotesPanel setId="s" initial="" />)
  const box = screen.getByRole('textbox')
  fireEvent.change(box, { target: { value: 'a' } })
  expect(h.note).not.toHaveBeenCalled()
  await act(() => vi.advanceTimersByTimeAsync(1000))
  fireEvent.change(box, { target: { value: 'ab' } })
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(h.note.mock.calls).toEqual([['s', 'a', '']])
  await act(async () => finish({ success: true }))
  expect(h.note.mock.calls[1]).toEqual(['s', 'ab', 'a'])
})

it('keeps the text and says so when a save fails, and saves what is left on leaving', async () => {
  h.note.mockResolvedValueOnce({ success: false, error: 'No.' })
  const { unmount } = render(<NotesPanel setId="s" initial="" />)
  const box = screen.getByRole('textbox')
  fireEvent.change(box, { target: { value: 'keep me' } })
  fireEvent.blur(box)
  expect(await screen.findByRole('button', { name: /Try again/ })).toBeInTheDocument()
  expect(box).toHaveValue('keep me')
  unmount()
  expect(h.note).toHaveBeenLastCalledWith('s', 'keep me', '')
})

it('turns a note into sections, and names the section that is not finished', async () => {
  render(<LessonEditor page={{ set: { id: 's', title: 'Set' }, sections: [], notes: [{ id: 'n', title: 'Mine', body: '# One\ntext\n# Two' }] }} />)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'n' } })
  expect(screen.getByDisplayValue('One')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save lesson' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Section 2 needs some text')
  expect(h.save).not.toHaveBeenCalled()
})
