/**
 * Where a highlight sits. Pure and client-safe.
 *
 * A highlight stores its words, where they started, and a little of what came
 * before. Lessons get edited, so on every read the words are looked for again:
 * same place first, then the nearest match, preferring one with the same lead-in.
 * Not found means the passage is gone; the highlight and its note are still
 * shown to the learner, just not on the page.
 */
export const LEAD = 32
export const MAX_QUOTE = 1000

export const COLORS = ['yellow', 'green', 'blue', 'pink'] as const
export type Color = (typeof COLORS)[number]

export interface Anchor {
  start: number
  quote: string
  lead: string
}

/** A selection that starts or ends inside a word takes in the whole word. */
export function wholeWords(text: string, start: number, end: number): [number, number] {
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  const word = /[\p{L}\p{N}]/u
  if (start === end) return [start, end]
  while (start > 0 && word.test(text[start]) && word.test(text[start - 1])) start--
  while (end < text.length && word.test(text[end]) && word.test(text[end - 1])) end++
  return [start, end]
}

export function makeAnchor(text: string, start: number, end: number): Anchor | null {
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  if (end <= start) return null
  return { start, quote: text.slice(start, end), lead: text.slice(Math.max(0, start - LEAD), start) }
}

export function locate(text: string, a: Anchor): number | null {
  if (a.quote === '') return null
  if (text.startsWith(a.quote, a.start) && text.slice(0, a.start).endsWith(a.lead)) return a.start
  let best: { at: number; score: number } | null = null
  for (let at = text.indexOf(a.quote); at !== -1; at = text.indexOf(a.quote, at + 1)) {
    let same = 0
    while (same < a.lead.length && at - 1 - same >= 0 && text[at - 1 - same] === a.lead[a.lead.length - 1 - same]) same++
    // A matching lead-in beats being close; closeness settles the rest.
    const score = same * 1e6 - Math.abs(at - a.start)
    if (!best || score > best.score) best = { at, score }
  }
  return best?.at ?? null
}

export interface Placed {
  id: string
  color: string
  start: number
  end: number
}

/** Cut one leaf into pieces that are each wholly inside or outside every
 *  highlight. Where two overlap, the later one is on top. */
export function cut(at: number, runs: readonly { text: string; bold: boolean }[], marks: readonly Placed[]): { text: string; bold: boolean; at: number; mark: Placed | null }[] {
  const out: { text: string; bold: boolean; at: number; mark: Placed | null }[] = []
  let pos = at
  for (const r of runs) {
    const end = pos + r.text.length
    const edges = new Set([pos, end])
    for (const m of marks) for (const e of [m.start, m.end]) if (e > pos && e < end) edges.add(e)
    const sorted = [...edges].sort((a, b) => a - b)
    for (let i = 0; i < sorted.length - 1; i++) {
      const from = sorted[i]
      const mark = marks.filter((m) => m.start <= from && m.end > from).at(-1) ?? null
      out.push({ text: r.text.slice(from - pos, sorted[i + 1] - pos), bold: r.bold, at: from, mark })
    }
    pos = end
  }
  return out
}
