/**
 * Lecture text: plain text with a few marks, turned into blocks. Pure and
 * client-safe. Nothing here can become HTML.
 *
 *   blank line        new paragraph
 *   ## Heading        a heading inside the section
 *   - item / 1. item  lists
 *   = formula         a formula on its own line
 *   | a | b |         a table, first row is the header
 *   **bold**          bold
 *
 *   :::remember … :::            what to keep           :::mistake … :::  a common slip
 *   :::detail Title … :::        a finer point          :::say … :::      how to say it out loud
 *   :::reveal Question … :::     answer hidden until asked for
 *   :::steps Prompt … :::        one step per line, shown one at a time
 *   :::choice Question … :::     "* right", "- wrong", "> why"
 *   :::number Question … :::     "answer 25 %" (optionally "within 1"), "> why"
 *   :::model key a=1 … :::       a live model from models.ts; the lines say what to try
 *
 * Text is never dropped: an unknown or half-written block shows as paragraphs.
 *
 * Every piece of text also gets an address (`at`), its offset in the section's
 * plain text. That is what a learner's highlight points at.
 */

export interface Run {
  text: string
  bold: boolean
}
export interface Leaf {
  at: number
  text: string
  runs: Run[]
}

export type Note = 'remember' | 'mistake' | 'detail' | 'say'

export type Block =
  | { kind: 'p'; text: Leaf }
  | { kind: 'h'; text: Leaf }
  | { kind: 'formula'; text: Leaf }
  | { kind: 'list'; ordered: boolean; items: Leaf[] }
  | { kind: 'table'; head: Leaf[]; rows: Leaf[][] }
  | { kind: 'note'; note: Note; title: Leaf | null; body: Block[] }
  | { kind: 'reveal'; question: Leaf; body: Block[] }
  | { kind: 'steps'; prompt: Leaf; steps: Leaf[] }
  | { kind: 'choice'; question: Leaf; options: { text: Leaf; right: boolean }[]; why: Leaf | null }
  | { kind: 'number'; question: Leaf; answer: number; unit: string; within: number; why: Leaf | null }
  | { kind: 'model'; model: string; start: Record<string, string>; body: Block[] }

export interface Lecture {
  blocks: Block[]
  /** Every leaf's text, joined by newlines: the string highlights index into. */
  text: string
}

const NOTES: readonly string[] = ['remember', 'mistake', 'detail', 'say']
const NAMES = [...NOTES, 'reveal', 'steps', 'choice', 'number', 'model']

function toRuns(source: string): Run[] {
  return source
    .split(/\*\*(.+?)\*\*/)
    .map((text, i) => ({ text, bold: i % 2 === 1 }))
    .filter((r) => r.text !== '')
}

export function parseNumber(s: string): number | null {
  const cleaned = s.replace(/[$,%\s]|x$|days?$|years?$/gi, '').replace(/^\((.+)\)$/, '-$1').replace(/[−–]/g, '-')
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(cleaned) ? Number(cleaned) : null
}

export function isRight(typed: string, block: { answer: number; within: number }): boolean {
  const n = parseNumber(typed)
  return n !== null && Math.abs(n - block.answer) <= block.within + 1e-9
}

interface Extra {
  example?: { prompt: string; steps: string[] } | null
  check?: { question: string; answer: string } | null
}

/** The whole section as blocks: its text, then its worked example and quick check. */
export function parseLecture(body: string, extra: Extra = {}): Lecture {
  let text = ''
  const leaf = (source: string): Leaf => {
    const runs = toRuns(source.trim())
    const plain = runs.map((r) => r.text).join('')
    const at = text === '' ? 0 : text.length + 1
    text = text === '' ? plain : `${text}\n${plain}`
    return { at, text: plain, runs }
  }

  function flow(lines: readonly string[]): Block[] {
    const out: Block[] = []
    let i = 0
    const take = (test: RegExp) => { const got: string[] = []; while (i < lines.length && test.test(lines[i])) got.push(lines[i++]); return got }
    while (i < lines.length) {
      const line = lines[i]
      if (line === '') { i++; continue }
      const open = line.match(/^:::(\w+)\s*(.*)$/)
      if (open && NAMES.includes(open[1])) {
        const start = ++i
        while (i < lines.length && lines[i] !== ':::') i++
        const inner = lines.slice(start, i)
        i++
        out.push(...directive(open[1], open[2], inner))
      } else if (line === ':::') i++
      else if (/^##+\s+\S/.test(line)) { out.push({ kind: 'h', text: leaf(line.replace(/^#+\s+/, '')) }); i++ }
      else if (/^=\s+\S/.test(line)) { out.push({ kind: 'formula', text: leaf(line.slice(1)) }); i++ }
      else if (/^[-•*]\s+\S/.test(line)) out.push({ kind: 'list', ordered: false, items: take(/^[-•*]\s+\S/).map((l) => leaf(l.replace(/^[-•*]\s+/, ''))) })
      else if (/^\d+\.\s+\S/.test(line)) out.push({ kind: 'list', ordered: true, items: take(/^\d+\.\s+\S/).map((l) => leaf(l.replace(/^\d+\.\s+/, ''))) })
      else if (/^\|.*\|$/.test(line)) {
        const rows = take(/^\|.*\|$/).map((l) => l.slice(1, -1).split('|')).filter((r) => !r.every((c) => /^\s*:?-*:?\s*$/.test(c)))
        const width = Math.max(...rows.map((r) => r.length), 0)
        const [head, ...rest] = rows.map((r) => Array.from({ length: width }, (_, c) => leaf(r[c] ?? '')))
        if (head) out.push({ kind: 'table', head, rows: rest })
      } else {
        const got = [lines[i++]]
        while (i < lines.length && lines[i] !== '' && !/^(:::|##+\s+\S|=\s+\S|[-•*]\s+\S|\d+\.\s+\S|\|.*\|$)/.test(lines[i])) got.push(lines[i++])
        out.push({ kind: 'p', text: leaf(got.join(' ')) })
      }
    }
    return out
  }

  function directive(name: string, arg: string, inner: string[]): Block[] {
    const lines = inner.filter((l) => l !== '')
    const why = () => { const w = lines.filter((l) => l.startsWith('>')).map((l) => l.slice(1).trim()).join(' '); return w ? leaf(w) : null }
    // Half-written: show what is there as ordinary text rather than guess.
    const asText = () => flow([arg, ...inner])
    if (NOTES.includes(name)) return [{ kind: 'note', note: name as Note, title: arg ? leaf(arg) : null, body: flow(inner) }]
    if (name === 'model') {
      const [model = '', ...pairs] = arg.split(/\s+/)
      return [{ kind: 'model', model, start: Object.fromEntries(pairs.map((p) => p.split('=')).filter((p) => p.length === 2)), body: flow(inner) }]
    }
    if (arg === '' || lines.length === 0) return asText()
    if (name === 'reveal') return [{ kind: 'reveal', question: leaf(arg), body: flow(inner) }]
    if (name === 'steps') return [{ kind: 'steps', prompt: leaf(arg), steps: lines.map(leaf) }]
    if (name === 'choice') {
      const options = lines.filter((l) => /^[*-]\s+\S/.test(l))
      if (options.length < 2 || options.filter((o) => o.startsWith('*')).length !== 1) return asText()
      const question = leaf(arg)
      return [{ kind: 'choice', question, options: options.map((o) => ({ right: o.startsWith('*'), text: leaf(o.slice(1)) })), why: why() }]
    }
    const given = lines.map((l) => l.match(/^answer\s+([^\s]+)\s*(.*?)(?:\s*within\s+([\d.]+))?$/)).find(Boolean)
    const answer = given ? parseNumber(given[1]) : null
    if (!given || answer === null) return asText()
    return [{ kind: 'number', question: leaf(arg), answer, unit: given[2], within: given[3] ? Number(given[3]) : Math.abs(answer) * 0.005, why: why() }]
  }

  const blocks = flow(body.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()))
  if (extra.example) blocks.push({ kind: 'steps', prompt: leaf(extra.example.prompt), steps: extra.example.steps.map(leaf) })
  if (extra.check) blocks.push({ kind: 'reveal', question: leaf(extra.check.question), body: [{ kind: 'p', text: leaf(extra.check.answer) }] })
  return { blocks, text }
}

/** The "remember" and "detail" boxes, for the recap that ends a lesson. */
export function recap(blocks: readonly Block[]): { remember: Block[]; details: { title: string; body: Block[] }[] } {
  const remember: Block[] = []
  const details: { title: string; body: Block[] }[] = []
  for (const b of blocks) {
    if (b.kind !== 'note') continue
    if (b.note === 'remember') remember.push(...b.body)
    if (b.note === 'detail') details.push({ title: b.title?.text ?? 'Good to know', body: b.body })
  }
  return { remember, details }
}
