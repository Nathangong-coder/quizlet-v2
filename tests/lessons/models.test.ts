import { describe, expect, it } from 'vitest'
import { dcfValue, EVENTS, findModel, irr, lboRun, MODELS, show, startOf, waccAt, type Model, type Output } from '@/lib/lessons/models'

const all = Object.entries(MODELS) as [string, Model][]
const run = (key: string, over: Record<string, number | string> = {}): Output => {
  const m = findModel(key)!
  const s = startOf(m, Object.fromEntries(Object.entries(over).map(([k, v]) => [k, String(v)])))
  return m.run(s.n, s.pick)
}
const row = (o: Output, label: string, table = 0) => {
  const r = o.tables[table].rows.find((x) => x.label.startsWith(label))
  if (!r) throw new Error(`no row ${label} in ${o.tables[table].rows.map((x) => x.label)}`)
  return r.value
}

describe('every live model', () => {
  it.each(all)('%s starts inside its limits and survives every extreme', (_, m) => {
    for (const x of m.inputs) {
      expect(x.value).toBeGreaterThanOrEqual(x.min)
      expect(x.value).toBeLessThanOrEqual(x.max)
      expect(Math.abs((x.value - x.min) / x.step - Math.round((x.value - x.min) / x.step)), `${x.key} is on a step`).toBeLessThan(1e-6)
    }
    const picks = m.choice?.options.map((o) => o.value) ?? ['']
    const ends = m.inputs.flatMap((x) => [x.min, x.max].map((v) => ({ [x.key]: v })))
    for (const pick of picks) for (const e of [{}, ...ends]) {
      const o = m.run({ ...startOf(m, {}).n, ...e }, pick)
      expect(o.say).not.toMatch(/NaN|Infinity|undefined/)
      for (const t of o.tables) for (const r of t.rows) expect(show(r.value, r.format), `${r.label} ${JSON.stringify(e)}`).not.toMatch(/NaN|∞/)
    }
  })
})

describe('the arithmetic', () => {
  it.each(Object.keys(EVENTS))('the balance sheet balances after: %s', (event) => {
    for (const tax of [0, 25, 40]) {
      const o = run('statements', { event, tax })
      expect(row(o, 'Total assets', 2)).toBeCloseTo(row(o, 'Liabilities and equity', 2))
      expect(row(o, 'Change in cash', 1)).toBeCloseTo(row(o, 'Cash', 2))
    }
  })

  it('statements agree with the worked answers', () => {
    expect(row(run('statements', { event: 'depreciation' }), 'Change in cash', 1)).toBeCloseTo(25)
    expect(row(run('statements', { event: 'goodwill' }), 'Change in cash', 1)).toBeCloseTo(0)
    expect(row(run('statements', { event: 'asset-sale', amount: 60 }), 'Change in cash', 1)).toBeCloseTo(82.5)
  })

  it('FIFO and LIFO share out the same total cost', () => {
    const o = run('inventory')
    for (const t of [0, 1]) expect(-row(o, 'Cost of goods sold', t) + row(o, 'Inventory left', t)).toBeCloseTo(2400)
  })

  it('deferred tax ends at zero', () => expect(row(run('deferred-tax', { year: 6 }), 'Deferred tax')).toBeCloseTo(0))

  it('dilution matches the treasury stock method', () => {
    expect(row(run('dilution'), 'From options')).toBeCloseTo(10 * (1 - 20 / 30))
    expect(row(run('dilution', { price: 15 }), 'From options')).toBe(0)
    expect(row(run('dilution', { price: 50 }), 'Convertible counted as debt')).toBe(0)
  })

  it('growth is worth nothing when returns equal the discount rate', () => {
    expect(row(run('value-driver', { roic: 9, growth: 5 }), 'Value /')).toBeCloseTo(row(run('value-driver', { roic: 9, growth: 0 }), 'Value /'))
    expect(row(run('value-driver', { roic: 8, rate: 10, growth: 4 }), 'Value /')).toBeCloseTo(8.333, 2)
  })

  it('relevering at the peers’ own debt gives the peers’ beta back', () => expect(row(run('capm', { peer: 1.3, peerDe: 40, de: 40 }), 'Relevered')).toBeCloseTo(1.3))

  it('WACC falls, then rises; without tax, debt never helps', () => {
    const at = (d: number, tax: number) => waccAt(d, 1, 4, tax).wacc
    expect(at(30, 25)).toBeLessThan(at(0, 25))
    expect(at(80, 25)).toBeGreaterThan(at(30, 25))
    for (const d of [10, 30, 60]) expect(at(d, 0)).toBeGreaterThanOrEqual(at(0, 0) - 1e-9)
    for (const [k, v] of Object.entries(waccAt(60, 1, 4, 25))) expect(v, k).toBeGreaterThan(waccAt(20, 1, 4, 25)[k as 'ke'] - 1)
  })

  it('terminal value methods agree on the growth they imply', () => {
    const o = run('terminal')
    const implied = row(run('terminal', { multiple: 9 }), 'Which implies growth', 1)
    expect(row(o, 'Terminal value', 1)).toBeCloseTo((100 * (1 + implied / 100)) / (0.09 - implied / 100))
  })

  it('mid-year timing is worth half a year of WACC', () => {
    const n = { growth: 8, margin: 20, reinvest: 4, wacc: 10, g: 2.5 }
    expect(dcfValue({ ...n, mid: true }).ev / dcfValue(n).ev).toBeCloseTo(Math.sqrt(1.1))
  })

  it('accretion: the quick rule and the full math agree on direction', () => {
    for (const price of [400, 600, 800, 1200]) for (const stock of [0, 30, 50, 100]) for (const pe of [8, 15, 30]) for (const rate of [3, 8, 12]) {
      const o = run('accretion', { price, stock, debt: 100 - stock, pe, rate })
      const gap = row(o, 'Seller\'s yield') - row(o, 'Cost of paying')
      if (Math.abs(gap) > 1e-6) expect(Math.sign(row(o, 'New EPS', 1) - 2)).toBe(Math.sign(gap))
    }
  })

  it('goodwill falls by the write-up less tax', () => expect(row(run('goodwill'), 'New goodwill') - row(run('goodwill', { intang: 220 }), 'New goodwill')).toBeCloseTo(75))

  it('an LBO’s three sources add up to the whole gain', () => {
    for (const n of [{}, { growth: -5, leverage: 6 }, { growth: 20, leverage: 1, exit: 14 }]) {
      const v = lboRun({ entry: 10, leverage: 5, growth: 6, exit: 10, years: 5, rate: 8, ...n })
      expect(v.fromGrowth + v.fromMultiple + v.fromDebt).toBeCloseTo(v.equity1 - v.equity0)
    }
  })

  it('IRR: textbook cases', () => {
    expect(irr([-100, 0, 0, 0, 0, 200])).toBeCloseTo(14.87, 1)
    expect(irr([-100, 0, 80, 0, 0, 160])).toBeCloseTo(26.3, 0)
  })

  it('the fund splits every dollar, 20% of the profit once caught up', () => {
    const o = run('carry', { multiple: 1.8, years: 4 })
    expect(row(o, 'Manager in total')).toBeCloseTo(16)
    expect(row(o, 'Investors in total')).toBeCloseTo(164)
    expect(row(run('carry', { multiple: 1.2 }), 'Manager in total')).toBe(0)
  })
})

it('ignores a start value that is off the scale or for something else', () => {
  expect(startOf(MODELS.bridge, { debt: '99999', cash: '200', nope: '1' }).n).toMatchObject({ debt: 300, cash: 200 })
  expect(startOf(findModel('statements')!, { event: 'nope' }).pick).toBe('depreciation')
  expect(findModel('constructor')).toBeNull()
})
