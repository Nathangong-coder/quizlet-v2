import type { Tally } from '@/lib/courses/load'

/** Right last time, then tried but missed, then untouched. */
export function Progress({ tally }: { tally: Tally }) {
  const pct = (n: number) => `${tally.cards === 0 ? 0 : (n / tally.cards) * 100}%`
  return (
    <div
      className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
      role="img"
      aria-label={`${tally.got} of ${tally.cards} right last time, ${tally.tried - tally.got} missed`}
    >
      <div className="bg-success" style={{ width: pct(tally.got) }} />
      <div className="bg-chart-4" style={{ width: pct(tally.tried - tally.got) }} />
    </div>
  )
}
