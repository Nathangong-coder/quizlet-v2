'use client'

import { useId, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { findModel, show, startOf, type Output } from '@/lib/lessons/models'
import { cn } from '@/lib/utils'

/** A small model inside a lecture: move an input, watch the numbers change. */
export function LiveModel({ name, start, children }: { name: string; start: Record<string, string>; children?: React.ReactNode }) {
  const id = useId()
  const model = findModel(name)
  const [state, setState] = useState(() => (model ? startOf(model, start) : { n: {}, pick: '' }))
  if (!model) return <>{children}</>
  const { choice } = model
  const out = model.run(state.n, state.pick)
  return (
    <section aria-label={model.title} className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h3 className="font-heading text-lg font-bold tracking-tight">{model.title}</h3>
        <Button size="sm" variant="ghost" onClick={() => setState(startOf(model, start))}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Reset</Button>
      </div>
      <div className="max-w-prose text-muted-foreground">{children}</div>

      {choice && (
        <label className="mt-4 block text-sm">
          <span className="mb-1 block font-medium">{choice.label}</span>
          <select value={state.pick} onChange={(e) => setState({ ...state, pick: e.target.value })} className="h-10 w-full max-w-sm rounded-[4px] border border-input bg-card px-2 text-base">
            {choice.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
      <div className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
        {model.inputs.map((x) => (
          <div key={x.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <label htmlFor={`${id}-${x.key}`}>{x.label}</label>
              <output htmlFor={`${id}-${x.key}`} className="metric font-semibold">{show(state.n[x.key], x.format)}</output>
            </div>
            <input
              id={`${id}-${x.key}`} type="range" min={x.min} max={x.max} step={x.step} value={state.n[x.key]}
              aria-valuetext={show(state.n[x.key], x.format)}
              onChange={(e) => setState({ ...state, n: { ...state.n, [x.key]: Number(e.target.value) } })}
              className="h-7 w-full cursor-pointer accent-primary"
            />
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap gap-x-8 gap-y-5 border-t border-border pt-4">
        {out.tables.map((t, i) => (
          <table key={i} className="min-w-[13.5rem] flex-1 self-start text-[15px]">
            {t.title && <caption className="pb-1.5 text-left text-sm font-semibold">{t.title}</caption>}
            <tbody>
              {t.rows.map((r, j) => (
                <tr key={j} className={cn(r.strong && 'border-t border-border font-semibold')}>
                  <th scope="row" className="py-1 pr-4 text-left" style={{ fontWeight: 'inherit' }}>{r.label}</th>
                  <td className="metric whitespace-nowrap py-1 text-right">{show(r.value, r.format)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      {out.bars && <Bars {...out.bars} />}
      <p aria-live="polite" className="mt-4 max-w-prose text-base leading-relaxed">{out.say}</p>
    </section>
  )
}

/** One series, so one color; every bar carries its own label and value. */
function Bars({ title, items }: NonNullable<Output['bars']>) {
  const values = items.map((x) => (Number.isFinite(x.value) ? x.value : 0))
  const top = Math.max(0, ...values), bottom = Math.min(0, ...values)
  const span = top - bottom || 1
  const zero = (-bottom / span) * 100
  return (
    <figure className="mt-5">
      <figcaption className="mb-2 text-sm font-semibold">{title}</figcaption>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm">
        {items.map((x, i) => (
          <div key={i} className="contents">
            <dt className="text-muted-foreground">{x.label}</dt>
            <dd aria-hidden="true" className="relative h-3">
              <span className={cn('absolute inset-y-0 bg-primary transition-[width,left] duration-150 motion-reduce:transition-none', values[i] < 0 ? 'rounded-l-[4px]' : 'rounded-r-[4px]')} style={{ left: `${values[i] < 0 ? zero - (-values[i] / span) * 100 : zero}%`, width: `${(Math.abs(values[i]) / span) * 100}%` }} />
              {bottom < 0 && <span className="absolute -inset-y-0.5 w-px bg-input" style={{ left: `${zero}%` }} />}
            </dd>
            <dd className="metric text-right">{show(x.value, x.format)}</dd>
          </div>
        ))}
      </dl>
    </figure>
  )
}
