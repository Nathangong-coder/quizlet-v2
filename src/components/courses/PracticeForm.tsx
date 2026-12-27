import { buttonVariants } from '@/components/ui/button'
import { difficultyRank } from '@/lib/courses/bank'
import type { PracticePage } from '@/lib/courses/load'
import { PRACTICE_COUNTS, type PracticeFilters } from '@/lib/courses/problems'
import { cn } from '@/lib/utils'

const SELECT = 'h-9 rounded-[4px] border border-input bg-card px-2 text-sm'

/** A plain GET form, so it works before hydration and the URL is the state. */
export function PracticeForm({ action, filters: f, options }: { action: string; filters: PracticeFilters; options: PracticePage['options'] }) {
  const difficulties = [...options.difficulties].sort((a, b) => difficultyRank(a.value) - difficultyRank(b.value))
  return (
    <form method="get" action={action} className="mt-5 space-y-4 rounded-xl border border-border bg-card p-4 print:hidden">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <Checks name="difficulty" legend="Difficulty" options={difficulties} chosen={f.difficulties} />
        <label className="text-sm">
          <span className="label mb-1.5 block">Show me</span>
          <select name="status" defaultValue={f.status} className={SELECT}>
            <option value="any">Everything</option>
            <option value="new">Not tried yet</option>
            <option value="missed">Missed last time</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="label mb-1.5 block">Asked at</span>
          <select name="bank" defaultValue={f.bank ?? ''} className={SELECT}>
            <option value="">Any bank</option>
            {options.banks.map((b) => <option key={b.value} value={b.value}>{b.value} ({b.count})</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="label mb-1.5 block">How many</span>
          <select name="count" defaultValue={f.count} className={SELECT}>
            {PRACTICE_COUNTS.map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="core" value="1" defaultChecked={f.coreOnly} className="h-4 w-4 accent-primary" />
          Learn-first questions only
        </label>
      </div>
      <details open={f.topics.length > 0 || f.types.length > 0}>
        <summary className="cursor-pointer select-none text-sm font-medium">Topics and question types{f.topics.length + f.types.length > 0 && ` (${f.topics.length + f.types.length} chosen)`}</summary>
        <div className="mt-3 space-y-4">
          <Checks name="topic" legend="Topic" options={options.topics} chosen={f.topics} />
          <Checks name="type" legend="Question type" options={options.types} chosen={f.types} />
        </div>
      </details>
      {/* The next draw is a different one, even with the same filters. */}
      <button type="submit" name="seed" value={f.seed + 1} className={cn(buttonVariants())}>New problem set</button>
    </form>
  )
}

function Checks({ name, legend, options, chosen }: { name: string; legend: string; options: { value: string; count: number }[]; chosen: string[] }) {
  return (
    <fieldset>
      <legend className="label mb-1.5">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <label key={o.value} className="cursor-pointer rounded-full border border-border px-2.5 py-1 text-xs has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring">
            <input type="checkbox" name={name} value={o.value} defaultChecked={chosen.includes(o.value)} className="sr-only" />
            {o.value} <span className="text-muted-foreground">{o.count}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
