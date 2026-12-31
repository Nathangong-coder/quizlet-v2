// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LearnPage } from '@/lib/lessons/load'

const h = vi.hoisted(() => ({ note: vi.fn(), read: vi.fn(), mark: vi.fn(), patch: vi.fn(), unmark: vi.fn(), ask: vi.fn(), card: vi.fn(), save: vi.fn(), review: vi.fn() }))
vi.mock('@/actions/lessons', () => ({ saveSetNote: h.note, markSectionRead: h.read, addLearnerCard: h.card, saveLesson: h.save, setCardLeftOut: vi.fn() }))
vi.mock('@/actions/highlights', () => ({ addHighlight: h.mark, updateHighlight: h.patch, deleteHighlight: h.unmark, askAboutHighlight: h.ask, deleteHighlightAnswer: vi.fn() }))
vi.mock('@/actions/confidence', () => ({ recordReview: h.review }))
vi.mock('@/actions/study-session', () => ({ startStudySession: vi.fn(), finishStudySession: vi.fn() }))
vi.mock('@/actions/courses', () => ({ saveCardResponse: vi.fn(), editImportedCard: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), back: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { toast } from 'sonner'
import { Lecture } from '@/components/lessons/Lecture'
import { LearnSteps } from '@/components/lessons/LearnSteps'
import { PracticePanel } from '@/components/lessons/PracticePanel'
import { LessonEditor } from '@/components/lessons/LessonEditor'
import { NotesPanel } from '@/components/lessons/NotesPanel'
import { pickedIn } from '@/components/lessons/SelectionBar'
import type { Problem } from '@/lib/courses/problems'
import { parseLecture } from '@/lib/lessons/markup'

const page: LearnPage = {
  set: { id: 's', title: 'Set' }, isOwner: false, tryThese: [], cards: 0, note: '', highlights: [], lesson: null, deck: null, facts: [], opener: null,
  sections: [
    { id: '1', read: false, title: 'First', body: 'Body one', example: { prompt: 'Try', steps: ['step a', 'step b'] }, check: { question: 'Why?', answer: 'Because' } },
    { id: '2', read: false, title: 'Second', body: 'Body two', example: null, check: null },
  ],
}

beforeEach(() => { for (const f of [h.note, h.mark, h.patch, h.unmark]) f.mockResolvedValue({ success: true }); h.read.mockResolvedValue({ success: true }); h.review.mockResolvedValue(undefined); window.scrollTo = vi.fn() as never })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks() })

const nextButton = () => screen.getAllByRole('button', { name: /Second/ }).at(-1)!

it('shows one section at a time and holds back the steps and the answer', async () => {
  render(<LearnSteps page={page} signedIn start={0} />)
  expect(screen.queryByText('Body two')).toBeNull()
  expect(screen.queryByText('step a')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show the first step' }))
  expect(screen.getByText('step a')).toBeInTheDocument()
  expect(screen.queryByText('step b')).toBeNull()
  expect(screen.queryByText('Because')).toBeNull()
  fireEvent.click(nextButton())
  expect(screen.getByText('Body two')).toBeInTheDocument()
  await waitFor(() => expect(h.read).toHaveBeenCalledWith('1'))
})

it('takes no notes and records nothing for a signed-out reader', () => {
  render(<LearnSteps page={page} signedIn={false} start={0} />)
  fireEvent.click(nextButton())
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

const lecture = (body: string) => render(<Lecture blocks={parseLecture(body).blocks} />)

it('marks a choice, explains it, and lets a wrong answer be tried again', () => {
  lecture(':::choice Which?\n- no\n* yes\n> because\n:::')
  expect(screen.queryByText('because')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'no' }))
  expect(screen.getByText('Not quite.')).toBeInTheDocument()
  expect(screen.getByText('because')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  fireEvent.click(screen.getByRole('button', { name: 'yes' }))
  expect(screen.getByText('Right.')).toBeInTheDocument()
})

it('checks a typed number without giving the answer away', () => {
  lecture(':::number How many?\nanswer 25 %\n> because\n:::')
  const box = screen.getByRole('textbox', { name: 'How many?' })
  const check = () => fireEvent.click(screen.getByRole('button', { name: 'Check' }))
  fireEvent.change(box, { target: { value: 'lots' } }); check()
  expect(screen.getByText(/Type a number/)).toBeInTheDocument()
  fireEvent.change(box, { target: { value: '20' } }); check()
  expect(screen.getByText(/Not yet/)).toBeInTheDocument()
  expect(screen.queryByText('because')).toBeNull()
  fireEvent.change(box, { target: { value: '25%' } }); check()
  expect(screen.getByText('because')).toBeInTheDocument()
})

it('runs a live model, resets it, and shows only the text of one it does not know', () => {
  lecture(':::model statements event=capex amount=50\nTry it.\n:::\n\n:::model nope\nStill here.\n:::')
  expect(screen.getByRole('combobox')).toHaveValue('capex')
  const amount = screen.getByRole('slider', { name: 'Amount' })
  fireEvent.change(amount, { target: { value: '80' } })
  expect(screen.getAllByText('($80)').length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
  expect(amount).toHaveValue('50')
  expect(screen.getByText('Still here.')).toBeInTheDocument()
})

it('turns a selection across bold text and paragraphs into one place in the lesson', () => {
  const { text, blocks } = parseLecture('Cash **rises** now.\n\nDebt falls.')
  const { container } = render(<Lecture blocks={blocks} />)
  const range = document.createRange()
  range.setStart(screen.getByText('rises').firstChild!, 2)
  range.setEnd(screen.getByText('Debt falls.').firstChild!, 4)
  const p = pickedIn(container, range)!
  expect(text.slice(p.start, p.end)).toBe('ses now.\nDebt')
})

const marked = (over = {}) => ({ id: 'h', sectionId: '1', start: 0, quote: 'Body', lead: '', color: 'yellow', note: '', answers: [], ...over })

it('shows a highlight in the text and saves the note written on it', async () => {
  render(<LearnSteps page={{ ...page, highlights: [marked()] }} signedIn start={0} />)
  fireEvent.click(document.querySelector('[data-mark="h"]')!)
  const note = screen.getByLabelText('Your note')
  fireEvent.change(note, { target: { value: 'mine' } })
  fireEvent.blur(note)
  await waitFor(() => expect(h.patch).toHaveBeenCalledWith('h', { note: 'mine' }))
  expect(await screen.findAllByText('Saved')).toBeTruthy()
})

it('keeps a note that could not be saved, and sends it again', async () => {
  h.patch.mockResolvedValueOnce({ success: false, error: 'No.' })
  render(<LearnSteps page={{ ...page, highlights: [marked()] }} signedIn start={0} />)
  fireEvent.click(document.querySelector('[data-mark="h"]')!)
  const note = screen.getByLabelText('Your note')
  fireEvent.change(note, { target: { value: 'mine' } })
  fireEvent.blur(note)
  fireEvent.click(await screen.findByRole('button', { name: 'Not saved. Try again' }))
  await waitFor(() => expect(h.patch).toHaveBeenCalledTimes(2))
  expect(note).toHaveValue('mine')
})

it('asks about a highlight, shows the answer, and keeps the question when it fails', async () => {
  h.ask.mockResolvedValueOnce({ success: false, error: 'Add an AI key first', detail: { fix: { label: 'Add an API key', href: '/settings/ai' } } }).mockResolvedValueOnce({ success: true, data: { id: 'a', question: 'Why?', answer: 'Since **so**.\n\n- one' } })
  render(<LearnSteps page={{ ...page, highlights: [marked()] }} signedIn start={0} />)
  fireEvent.click(document.querySelector('[data-mark="h"]')!)
  const box = screen.getByLabelText('Your question')
  fireEvent.change(box, { target: { value: 'Why?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Add an AI key first')
  expect(screen.getByRole('link', { name: 'Add an API key' })).toHaveAttribute('href', '/settings/ai')
  expect(box).toHaveValue('Why?')
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  expect(await screen.findByText('so')).toBeInTheDocument()
  expect(box).toHaveValue('')
})

it('puts a highlight back when it could not be removed', async () => {
  h.unmark.mockResolvedValue({ success: false, error: 'No.' })
  render(<LearnSteps page={{ ...page, highlights: [marked()] }} signedIn start={0} />)
  fireEvent.click(document.querySelector('[data-mark="h"]')!)
  fireEvent.click(screen.getByRole('button', { name: 'Remove highlight' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No.'))
  expect(document.querySelector('[data-mark="h"]')).toBeTruthy()
})

it('still lists a highlight whose words have left the lesson', () => {
  render(<LearnSteps page={{ ...page, highlights: [marked({ quote: 'Gone words', note: 'my note' }), marked({ id: 'i', sectionId: null, quote: 'Old section' })] }} signedIn start={0} />)
  expect(screen.getByText('Gone words')).toBeInTheDocument()
  expect(screen.getByText('my note')).toBeInTheDocument()
  expect(screen.getAllByText('No longer in the lesson')).toHaveLength(2)
  expect(document.querySelector('[data-mark]')).toBeNull()
})

it('ends with everything to remember', () => {
  render(<LearnSteps page={{ ...page, sections: [{ id: '1', read: false, title: 'First', body: ':::remember\n- Keep this\n:::\n\n:::detail Small print\nFine.\n:::', example: null, check: null }] }} signedIn start={1} />)
  expect(screen.getByText('Keep this')).toBeInTheDocument()
  expect(screen.getByText('Small print')).toBeInTheDocument()
})

it('lets the owner insert a ready-made block and see how it will look', () => {
  render(<LessonEditor page={{ set: { id: 's', title: 'Set' }, notes: [], sections: [{ id: '1', title: 'One', body: 'Start.', example: null, check: null }] }} />)
  const menu = screen.getByRole('combobox', { name: 'Insert into section 1' })
  for (const o of [...menu.querySelectorAll('option')].slice(1)) {
    const { blocks } = parseLecture(o.value)
    expect(blocks.map((b) => b.kind), o.textContent!).toHaveLength(1)
    expect(blocks[0].kind, o.textContent!).not.toBe('p')
  }
  fireEvent.change(menu, { target: { value: [...menu.querySelectorAll('option')].find((o) => o.textContent === 'Multiple choice')!.value } })
  expect(screen.getByLabelText<HTMLTextAreaElement>('Text').value).toMatch(/^Start\.\n\n:::choice/)
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
  expect(screen.getByRole('button', { name: 'The right answer' })).toBeInTheDocument()
})

const facts = [{ id: 'a', front: 'Front A', back: 'Back A', sectionId: '1', last: null }, { id: 'b', front: 'Front B', back: 'Back B', sectionId: '1', last: null }]
const inCards = (name: string) => fireEvent.click(within(screen.getByLabelText('Cards for this part')).getByRole('button', { name }))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('ends a section in its own cards, brings a missed one back, and records only the first try', async () => {
  render(<LearnSteps page={{ ...page, facts }} signedIn start={0} />)
  expect(screen.queryByText('Back A')).toBeNull()
  inCards('Show answer'); inCards('Not yet')
  expect(screen.getByText('Front B')).toBeInTheDocument()
  inCards('Show answer'); inCards('Knew it')
  expect(screen.getByText('Front A')).toBeInTheDocument()
  inCards('Show answer'); inCards('Knew it')
  expect(screen.getByRole('status')).toHaveTextContent('You knew 1 of 2 first time')
  expect(h.review.mock.calls).toEqual([['a', false], ['b', true]])
  fireEvent.click(nextButton())
  expect(screen.queryByLabelText('Cards for this part')).toBeNull()
})

it('lets a signed-out reader use the cards and saves nothing', () => {
  render(<LearnSteps page={{ ...page, facts }} signedIn={false} start={0} />)
  inCards('Show answer'); inCards('Knew it')
  expect(h.review).not.toHaveBeenCalled()
})

it('asks before it tells: a remember box waits for the end when the section has cards', () => {
  const sections = [{ ...page.sections[1], id: '1', body: 'Text.\n\n:::remember\n- Keep this\n:::' }]
  const { rerender } = render(<LearnSteps key="cards" page={{ ...page, sections, facts }} signedIn start={0} />)
  expect(screen.queryByText('Keep this')).toBeNull()
  rerender(<LearnSteps key="marked" page={{ ...page, sections, facts, highlights: [marked({ quote: 'Keep this', start: 6 })] }} signedIn start={0} />)
  expect(document.querySelector('[data-mark="h"]')).toHaveTextContent('Keep this')
  rerender(<LearnSteps key="none" page={{ ...page, sections }} signedIn start={0} />)
  expect(screen.getByText('Keep this')).toBeInTheDocument()
})

it('opens on a question and brings the first try back at the end', () => {
  const opener: Problem = { cardId: 'q', setId: 's', question: 'Why is cash not profit?', answer: 'Timing.', media: [], labels: null, parentQuestion: null, askedAt: [], otherWordings: [], last: null, response: '' }
  render(<LearnSteps page={{ ...page, sections: [page.sections[1]], opener, cards: 1 }} signedIn start={0} />)
  expect(screen.queryByText('Timing.')).toBeNull()
  click('Try it now')
  fireEvent.change(screen.getByLabelText('Your first try'), { target: { value: 'Not sure' } })
  fireEvent.click(screen.getAllByRole('button', { name: 'Practice' }).at(-1)!)
  expect(screen.getByText(/Improve on your first try/)).toBeInTheDocument()
  expect(screen.getByLabelText('Your answer')).toHaveValue('Not sure')
})

it('offers only what a small deck and a signed-out visitor can use', () => {
  render(<PracticePanel setId="s" deck={{ setId: 'd', cards: 5, match: false }} questions={3} signedIn={false} />)
  expect(screen.getByRole('link', { name: 'Open the cards' })).toHaveAttribute('href', '/sets/d')
  expect(screen.queryByRole('link', { name: /^Match/ })).toBeNull()
  expect(screen.queryByRole('link', { name: /^Quiz/ })).toBeNull()
  expect(screen.getByRole('link', { name: 'Work the problem set' })).toHaveAttribute('href', '/sets/s/problems')
})
