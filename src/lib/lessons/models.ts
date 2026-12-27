/**
 * Live models for lectures: change an input, watch the numbers move. Pure and
 * client-safe, so every one is tested without a browser. Teaching models, not
 * valuation tools: each keeps only what its lesson is about.
 */

export type Format = 'money' | 'pct' | 'x' | 'num' | 'days' | 'perShare'

export interface Input {
  key: string
  label: string
  min: number
  max: number
  step: number
  value: number
  format: Format
}
export interface Row {
  label: string
  value: number
  format: Format
  strong?: boolean
}
export interface Output {
  tables: { title?: string; rows: Row[] }[]
  bars?: { title: string; items: { label: string; value: number; format: Format }[] }
  /** One plain sentence on what the numbers now say. */
  say: string
}
export interface Choice {
  key: string
  label: string
  value: string
  options: { value: string; label: string }[]
}
export interface Model {
  title: string
  choice?: Choice
  inputs: Input[]
  run: (n: Record<string, number>, pick: string) => Output
}

export function show(v: number, f: Format): string {
  if (!Number.isFinite(v)) return 'n/a'
  const fixed = (d: number) => Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
  const neg = (s: string) => (v < 0 && /[1-9]/.test(s) ? `(${s})` : s)
  if (f === 'money') return neg(`$${fixed(Math.abs(v) < 100 && Math.abs(v % 1) > 0.049 && Math.abs(v % 1) < 0.951 ? 1 : 0)}`)
  if (f === 'perShare') return neg(`$${fixed(2)}`)
  if (f === 'pct') return neg(`${fixed(1)}%`)
  if (f === 'x') return neg(`${fixed(1)}x`)
  if (f === 'days') return `${neg(fixed(0))} days`
  return neg(fixed(Number.isInteger(v) ? 0 : 1))
}

const i = (key: string, label: string, value: number, min: number, max: number, step: number, format: Format): Input => ({ key, label, value, min, max, step, format })
const r = (label: string, value: number, format: Format = 'money', strong = false): Row => ({ label, value, format, strong })
const sum = (rows: readonly [string, number][]) => rows.reduce((n, [, v]) => n + v, 0)
const m = (v: number) => show(v, 'money')
const p = (v: number) => show(v, 'pct')

/* ---------- the three statements ---------- */

type Lines = [string, number][]
interface Effect {
  income?: Lines
  cfo?: Lines
  cfi?: Lines
  cff?: Lines
  assets?: Lines
  liabilities?: Lines
  equity?: number
  noTax?: boolean
  why: string
}

export const EVENTS: Record<string, { label: string; of: (a: number) => Effect }> = {
  depreciation: { label: 'Depreciation is recorded', of: (a) => ({ income: [['Depreciation', -a]], cfo: [['Add back depreciation', a]], assets: [['PP&E', -a]], why: 'No cash was paid for the depreciation itself. The only cash effect is the tax it saves.' }) },
  'credit-sale': { label: 'A sale is made on credit', of: (a) => ({ income: [['Revenue', a]], cfo: [['Increase in receivables', -a]], assets: [['Receivables', a]], why: 'Profit rises before any customer has paid, yet the tax is due. Cash falls.' }) },
  collect: { label: 'The customer pays the bill', of: (a) => ({ cfo: [['Decrease in receivables', a]], assets: [['Receivables', -a]], why: 'The income statement already counted this sale. One asset turns into another.' }) },
  'buy-inventory': { label: 'Inventory is bought with cash', of: (a) => ({ cfo: [['Increase in inventory', -a]], assets: [['Inventory', a]], why: 'Nothing has been sold, so there is no expense yet.' }) },
  'sell-inventory': { label: 'That inventory sells for twice its cost', of: (a) => ({ income: [['Revenue', 2 * a], ['Cost of goods sold', -a]], cfo: [['Decrease in inventory', a]], assets: [['Inventory', -a]], why: 'The cost reaches the income statement only now, in the same period as the sale.' }) },
  prepayment: { label: 'A customer pays in advance', of: (a) => ({ cfo: [['Increase in deferred revenue', a]], liabilities: [['Deferred revenue', a]], why: 'Cash is in, but the work is still owed, so it is a liability and not revenue.' }) },
  deliver: { label: 'The prepaid work is delivered', of: (a) => ({ income: [['Revenue', a]], cfo: [['Decrease in deferred revenue', -a]], liabilities: [['Deferred revenue', -a]], why: 'Revenue arrives without cash. The cash came earlier; only the tax is left to pay.' }) },
  accrue: { label: 'Wages are earned but not paid', of: (a) => ({ income: [['Operating expenses', -a]], cfo: [['Increase in accrued expenses', a]], liabilities: [['Accrued expenses', a]], why: 'The expense counts now and the cash leaves later, so cash is briefly higher by the tax saved.' }) },
  prepay: { label: 'Next year\'s rent is paid early', of: (a) => ({ cfo: [['Increase in prepaid expenses', -a]], assets: [['Prepaid expenses', a]], why: 'Paid but not used up, so it waits on the balance sheet as an asset.' }) },
  capex: { label: 'Equipment is bought with cash', of: (a) => ({ cfi: [['Capital expenditures', -a]], assets: [['PP&E', a]], why: 'It will be used for years, so the income statement feels it later, as depreciation.' }) },
  borrow: { label: 'The company borrows', of: (a) => ({ cff: [['Debt issued', a]], liabilities: [['Debt', a]], why: 'Borrowing is not income and repaying is not an expense. Only interest is.' }) },
  interest: { label: 'Interest is paid in cash', of: (a) => ({ income: [['Interest expense', -a]], why: 'A real cash cost, softened by the tax deduction.' }) },
  pik: { label: 'Interest is added to the loan (PIK)', of: (a) => ({ income: [['Interest expense', -a]], cfo: [['Add back PIK interest', a]], liabilities: [['Debt', a]], why: 'The expense is real but unpaid. Cash gains the tax saving and the debt grows.' }) },
  dividend: { label: 'A dividend is paid', of: (a) => ({ cff: [['Dividends paid', -a]], equity: -a, why: 'A share-out of profit already earned, so it never touches the income statement.' }) },
  buyback: { label: 'Shares are bought back', of: (a) => ({ cff: [['Shares repurchased', -a]], equity: -a, why: 'The same as a dividend on all three statements. The difference is that the share count falls.' }) },
  'stock-pay': { label: 'Staff are paid in stock', of: (a) => ({ income: [['Stock-based compensation', -a]], cfo: [['Add back stock-based compensation', a]], equity: a, why: 'No cash leaves. The cost lands on existing shareholders, who now own a smaller slice.' }) },
  'write-down': { label: 'An asset is written down', of: (a) => ({ income: [['Write-down', -a]], cfo: [['Add back write-down', a]], assets: [['PP&E', -a]], why: 'Assumes the loss is deductible now. Many are not until the asset is sold, which would create a deferred tax asset.' }) },
  goodwill: { label: 'Goodwill is impaired', of: (a) => ({ income: [['Goodwill impairment', -a]], cfo: [['Add back impairment', a]], assets: [['Goodwill', -a]], noTax: true, why: 'In a stock deal goodwill has no tax basis, so there is no deduction and cash does not move at all.' }) },
  'asset-sale': { label: 'Equipment sells for 1.5x its book value', of: (a) => ({ income: [['Gain on sale', a / 2]], cfo: [['Subtract the gain', -a / 2]], cfi: [['Proceeds from sale', a * 1.5]], assets: [['PP&E', -a]], why: 'The whole price is an investing inflow, so the gain comes out of operating cash to avoid counting it twice.' }) },
}

const statements: Model = {
  title: 'Three statements, live',
  choice: { key: 'event', label: 'What happens', value: 'depreciation', options: Object.entries(EVENTS).map(([value, e]) => ({ value, label: e.label })) },
  inputs: [i('amount', 'Amount', 100, 10, 200, 10, 'money'), i('tax', 'Tax rate', 25, 0, 40, 5, 'pct')],
  run: ({ amount, tax }, pick) => {
    const e = (EVENTS[pick] ?? EVENTS.depreciation).of(amount)
    const pretax = sum(e.income ?? [])
    const taxes = e.noTax ? 0 : (-pretax * tax) / 100
    const ni = pretax + taxes
    const cash = ni + sum(e.cfo ?? []) + sum(e.cfi ?? []) + sum(e.cff ?? [])
    const lines = (l: Lines | undefined) => (l ?? []).map(([a, v]) => r(a, v))
    const retained = ni + (e.equity ?? 0)
    return {
      tables: [
        { title: 'Income statement', rows: [...lines(e.income), ...(pretax !== 0 ? [r('Taxes', taxes)] : []), r('Net income', ni, 'money', true)] },
        { title: 'Cash flow', rows: [r('Net income', ni), ...lines(e.cfo), ...lines(e.cfi), ...lines(e.cff), r('Change in cash', cash, 'money', true)] },
        { title: 'Balance sheet', rows: [r('Cash', cash), ...lines(e.assets), r('Total assets', cash + sum(e.assets ?? []), 'money', true), ...lines(e.liabilities), r('Equity', retained), r('Liabilities and equity', sum(e.liabilities ?? []) + retained, 'money', true)] },
      ],
      say: e.why,
    }
  },
}

/* ---------- accounting ---------- */

const cashCycle: Model = {
  title: 'The cash cycle, live',
  inputs: [i('revenue', 'Revenue', 730, 365, 1460, 5, 'money'), i('cogs', 'COGS, % of revenue', 60, 20, 90, 5, 'pct'), i('dso', 'Days to collect', 45, 0, 120, 5, 'days'), i('dio', 'Days in inventory', 60, 0, 150, 5, 'days'), i('dpo', 'Days to pay suppliers', 40, 0, 120, 5, 'days')],
  run: ({ revenue, cogs, dso, dio, dpo }) => {
    const c = (revenue * cogs) / 100
    const ar = (revenue * dso) / 365, inv = (c * dio) / 365, ap = (c * dpo) / 365
    const nwc = ar + inv - ap
    const cycle = dso + dio - dpo
    return { tables: [{ rows: [r('Receivables', ar), r('Inventory', inv), r('Payables', -ap), r('Cash tied up', nwc, 'money', true), r('Cash conversion cycle', cycle, 'days', true)] }], say: cycle < 0 ? 'Customers pay before suppliers do. Growth now brings cash in.' : `Each dollar comes back ${cycle} days after it goes out. Growing revenue 10% would lock up about ${m(nwc * 0.1)} more.` }
  },
}

const inventory: Model = {
  title: 'FIFO against LIFO, live',
  inputs: [i('newCost', 'Cost of the newer units', 14, 6, 20, 1, 'money'), i('sold', 'Units sold (200 available)', 120, 20, 200, 10, 'num')],
  run: ({ newCost, sold }) => {
    // 100 old units at $10, 100 newer ones at newCost, all sold at $25.
    const cost = (first: number, second: number) => Math.min(sold, 100) * first + Math.max(sold - 100, 0) * second
    const total = 100 * 10 + 100 * newCost
    const fifo = cost(10, newCost), lifo = cost(newCost, 10)
    const table = (title: string, c: number) => ({ title, rows: [r('Revenue', sold * 25), r('Cost of goods sold', -c), r('Gross profit', sold * 25 - c, 'money', true), r('Inventory left', total - c)] })
    return { tables: [table('FIFO: oldest cost out first', fifo), table('LIFO: newest cost out first', lifo)], say: fifo === lifo ? 'The two agree: costs did not change, or everything was sold.' : `With costs ${newCost > 10 ? 'rising' : 'falling'}, ${newCost > 10 ? 'LIFO' : 'FIFO'} shows ${m(Math.abs(lifo - fifo))} less profit. The goods, the customers and the pre-tax cash are identical.` }
  },
}

const deferredTax: Model = {
  title: 'Book tax against cash tax, live',
  inputs: [i('cost', 'Equipment cost', 600, 100, 1200, 100, 'money'), i('book', 'Life in the books (years)', 6, 2, 10, 1, 'num'), i('taxLife', 'Life for tax (years)', 3, 1, 10, 1, 'num'), i('tax', 'Tax rate', 25, 10, 40, 5, 'pct'), i('year', 'Look at year', 1, 1, 10, 1, 'num')],
  run: ({ cost, book, taxLife, tax, year }) => {
    const dep = (life: number, y: number) => (y <= life ? cost / life : 0)
    const total = (life: number) => (cost * Math.min(year, life)) / life
    const pre = 400 // profit before this depreciation
    const bookTax = ((pre - dep(book, year)) * tax) / 100, cashTax = ((pre - dep(taxLife, year)) * tax) / 100
    const dtl = ((total(taxLife) - total(book)) * tax) / 100
    return {
      tables: [{ rows: [r('Book depreciation this year', dep(book, year)), r('Tax depreciation this year', dep(taxLife, year)), r('Tax on the income statement', bookTax), r('Tax actually paid', cashTax), r(dtl < 0 ? 'Deferred tax asset' : 'Deferred tax liability', Math.abs(dtl), 'money', true)] }],
      bars: { title: 'Deferred tax balance by year', items: Array.from({ length: Math.max(book, taxLife) }, (_, k) => ({ label: `${k + 1}`, value: (((cost * Math.min(k + 1, taxLife)) / taxLife - (cost * Math.min(k + 1, book)) / book) * tax) / 100, format: 'money' as const })) },
      say: Math.abs(dtl) < 0.01 ? 'The two sets of books agree in total. The difference was only ever timing.' : dtl > 0 ? `${m(dtl)} less tax has been paid so far than the income statement shows. It will be paid later.` : `${m(-dtl)} more tax has been paid so far than the income statement shows.`,
    }
  },
}

const operatingLeverage: Model = {
  title: 'Fixed costs, live',
  inputs: [i('fixed', 'Fixed costs', 300, 0, 500, 25, 'money'), i('variable', 'Variable costs, % of revenue', 50, 10, 80, 5, 'pct'), i('change', 'Change in revenue', 10, -50, 50, 5, 'pct')],
  run: ({ fixed, variable, change }) => {
    const profit = (rev: number) => rev * (1 - variable / 100) - fixed
    const before = profit(1000), now = profit(1000 * (1 + change / 100))
    const even = fixed / (1 - variable / 100)
    return { tables: [{ rows: [r('Revenue, was $1,000', 1000 * (1 + change / 100)), r('Operating income before', before), r('Operating income now', now, 'money', true), r('Change in operating income', before > 0 ? (now / before - 1) * 100 : NaN, 'pct', true), r('Break-even revenue', even)] }], say: before > 0 && change !== 0 ? `A ${p(change)} move in revenue became a ${p((now / before - 1) * 100)} move in profit.` : before <= 0 ? 'These costs lose money even before revenue changes.' : 'Move revenue and watch profit move by more.' }
  },
}

/* ---------- enterprise and equity value ---------- */

const bridge: Model = {
  title: 'The bridge, live',
  inputs: [i('equity', 'Equity value', 800, 100, 2000, 50, 'money'), i('debt', 'Debt', 300, 0, 1000, 25, 'money'), i('pref', 'Preferred stock', 50, 0, 300, 10, 'money'), i('nci', 'Noncontrolling interests', 40, 0, 300, 10, 'money'), i('cash', 'Cash', 150, 0, 1000, 25, 'money'), i('assoc', 'Stakes in other companies', 40, 0, 300, 10, 'money'), i('ebitda', 'EBITDA', 100, 20, 300, 10, 'money')],
  run: ({ equity, debt, pref, nci, cash, assoc, ebitda }) => {
    const ev = equity + debt + pref + nci - cash - assoc
    return { tables: [{ rows: [r('Equity value', equity), r('Plus debt, preferred and minorities', debt + pref + nci), r('Less cash and outside stakes', -(cash + assoc)), r('Enterprise value', ev, 'money', true), r('EV / EBITDA', ev / ebitda, 'x')] }], say: ev < 0 ? 'Negative: the market is paying less than the net cash. It expects that cash to be burned or trapped.' : ev < equity ? 'More cash and outside assets than claims, so the business costs less than its shares.' : `Other investors hold claims of ${m(ev - equity)} net, on top of the shareholders.` }
  },
}

const evEvent: Model = {
  title: 'What moves which value, live',
  choice: { key: 'event', label: 'What happens', value: 'debt', options: [{ value: 'debt', label: 'Borrow and keep the cash' }, { value: 'stock', label: 'Issue shares and keep the cash' }, { value: 'dividend', label: 'Pay a dividend from cash' }, { value: 'buyback', label: 'Buy back shares with cash' }, { value: 'repay', label: 'Repay debt from cash' }, { value: 'factory', label: 'Buy a factory with cash' }, { value: 'debt-factory', label: 'Borrow to buy a factory' }] },
  inputs: [i('amount', 'Amount', 100, 0, 200, 10, 'money')],
  run: ({ amount: a }, pick) => {
    const d: Record<string, [number, number, number, string]> = {
      debt: [0, a, a, 'New debt and new cash cancel out. No one changed what the business does.'],
      stock: [a, 0, a, 'Shareholders put in cash and own that cash. The business is untouched.'],
      dividend: [-a, 0, -a, 'Cash leaves for the shareholders, so their claim falls by the same amount.'],
      buyback: [-a, 0, -a, 'The same as a dividend, except some holders took all the cash and left.'],
      repay: [0, -a, -a, 'Debt and cash fall together. Neither value moves.'],
      factory: [0, 0, -a, 'Idle cash became an operating asset. Enterprise value rises, and equity holders own the same total.'],
      'debt-factory': [0, a, 0, 'Lenders paid for a new operating asset, so the business is bigger and shareholders own what they did.'],
    }
    const [de, dd, dc, say] = d[pick] ?? d.debt
    const row = (e: number, debt: number, cash: number) => [r('Equity value', e, 'money', true), r('Debt', debt), r('Cash', -cash), r('Enterprise value', e + debt - cash, 'money', true)]
    return { tables: [{ title: 'Before', rows: row(1000, 300, 200) }, { title: 'After', rows: row(1000 + de, 300 + dd, 200 + dc) }], say: `${say} (In theory, before the market has an opinion.)` }
  },
}

const dilution: Model = {
  title: 'Diluted shares, live',
  inputs: [i('price', 'Share price', 30, 5, 80, 1, 'money'), i('options', 'Options (millions)', 10, 0, 30, 1, 'num'), i('strike', 'Strike price', 20, 5, 60, 1, 'money'), i('rsu', 'RSUs (millions)', 2, 0, 10, 1, 'num'), i('conv', 'Convertible bond', 100, 0, 300, 20, 'money'), i('convPrice', 'Conversion price', 40, 10, 80, 5, 'money')],
  run: ({ price, options, strike, rsu, conv, convPrice }) => {
    const opt = price > strike ? options - (options * strike) / price : 0
    const cv = price > convPrice ? conv / convPrice : 0
    const shares = 100 + opt + rsu + cv
    return { tables: [{ rows: [r('Basic shares (millions)', 100, 'num'), r('From options', opt, 'num'), r('From RSUs', rsu, 'num'), r('From the convertible', cv, 'num'), r('Diluted shares', shares, 'num', true), r('Diluted equity value', shares * price, 'money', true), r('Convertible counted as debt', cv > 0 ? 0 : conv)] }], say: `${price > strike ? `Holders pay ${m(options * strike)} to exercise, which buys back ${show((options * strike) / price, 'num')} million shares.` : 'The options are out of the money, so nobody exercises.'} ${cv > 0 ? 'The bond converts, so it is shares and not debt.' : conv > 0 ? 'The bond does not convert, so it stays in debt.' : ''}`.trim() }
  },
}

/* ---------- valuation ---------- */

const valueDriver: Model = {
  title: 'What a multiple is made of, live',
  inputs: [i('growth', 'Growth forever', 3, 0, 6, 0.5, 'pct'), i('roic', 'Return on new investment', 12, 4, 40, 1, 'pct'), i('rate', 'Discount rate', 9, 7, 15, 0.5, 'pct')],
  run: ({ growth: g, roic, rate }) => {
    const reinvest = g / roic
    const multiple = (1 - reinvest) / ((rate - g) / 100)
    const flat = 100 / rate
    return { tables: [{ rows: [r('Profit reinvested to grow', reinvest * 100, 'pct'), r('Left as free cash flow', (1 - reinvest) * 100, 'pct'), r('Value / after-tax operating profit', multiple, 'x', true), r('Same company with no growth', flat, 'x')] }], say: Math.abs(roic - rate) < 0.01 ? 'New projects earn exactly what they cost. Growth adds nothing, whatever the rate.' : roic < rate ? 'Every dollar reinvested earns less than it costs. Growing faster makes this company worth less.' : 'New projects earn more than they cost, so growth is worth paying for.' }
  },
}

const leverageMultiples: Model = {
  title: 'Debt and the two multiples, live',
  inputs: [i('debt', 'Debt', 0, 0, 800, 50, 'money'), i('interest', 'Interest rate', 6, 2, 12, 0.5, 'pct'), i('ebit', 'EBIT', 100, 60, 200, 10, 'money')],
  run: ({ debt, interest, ebit }) => {
    // Enterprise value held at 1,000; tax 25%; D&A 25.
    const ni = (ebit - (debt * interest) / 100) * 0.75
    const eq = 1000 - debt
    const unlevered = 1000 / (ebit * 0.75)
    const pe = eq / ni
    return { tables: [{ rows: [r('Enterprise value (held fixed)', 1000), r('EV / EBITDA', 1000 / (ebit + 25), 'x', true), r('Equity value', eq), r('Net income', ni), r('P / E', ni > 0 ? pe : NaN, 'x', true)] }], say: ni <= 0 ? 'Interest has eaten the profit, so P / E means nothing.' : debt === 0 ? 'Add debt. EV / EBITDA will not notice, and P / E will.' : `EV / EBITDA has not moved. P / E went from ${show(unlevered, 'x')} to ${show(pe, 'x')} because debt at an after-tax cost of ${p(interest * 0.75)} replaced equity.` }
  },
}

/* ---------- DCF ---------- */

const fcf: Model = {
  title: 'EBIT to free cash flow, live',
  inputs: [i('ebit', 'EBIT', 200, 50, 400, 10, 'money'), i('tax', 'Tax rate', 25, 0, 40, 5, 'pct'), i('da', 'D&A', 60, 0, 150, 10, 'money'), i('capex', 'CapEx', 80, 0, 250, 10, 'money'), i('nwc', 'Increase in working capital', 20, -60, 100, 10, 'money'), i('interest', 'Interest expense', 40, 0, 120, 10, 'money'), i('repay', 'Debt repayment', 30, 0, 100, 10, 'money')],
  run: ({ ebit, tax, da, capex, nwc, interest, repay }) => {
    const u = ebit * (1 - tax / 100) + da - capex - nwc
    const l = u - interest * (1 - tax / 100) - repay
    return { tables: [{ title: 'Unlevered: for everyone', rows: [r('EBIT after tax (NOPAT)', ebit * (1 - tax / 100)), r('Plus D&A', da), r('Less CapEx', -capex), r('Less increase in working capital', -nwc), r('Unlevered free cash flow', u, 'money', true)] }, { title: 'Levered: for shareholders', rows: [r('Unlevered free cash flow', u), r('Less interest after tax', -interest * (1 - tax / 100)), r('Less debt repayment', -repay), r('Levered free cash flow', l, 'money', true)] }], say: capex < da ? 'CapEx is below D&A. That is fine for a year, but a company cannot shrink its assets forever and keep growing.' : `Of ${m(ebit)} in operating profit, ${m(u)} reaches the investors and ${m(l)} reaches shareholders.` }
  },
}

const capm: Model = {
  title: 'Beta and cost of equity, live',
  inputs: [i('peer', 'Peers\' levered beta', 1.2, 0.4, 2.4, 0.1, 'num'), i('peerDe', 'Peers\' debt / equity', 25, 0, 150, 5, 'pct'), i('de', 'Our debt / equity', 50, 0, 200, 5, 'pct'), i('rf', 'Risk-free rate', 4, 1, 7, 0.25, 'pct'), i('erp', 'Equity risk premium', 5, 3, 8, 0.25, 'pct')],
  run: ({ peer, peerDe, de, rf, erp }) => {
    const u = peer / (1 + (0.75 * peerDe) / 100)
    const l = u * (1 + (0.75 * de) / 100)
    const n = (label: string, v: number, s = false): Row => ({ label, value: Math.round(v * 100) / 100, format: 'num', strong: s })
    return { tables: [{ rows: [n('Peers\' unlevered beta', u), n('Relevered for our debt', l, true), r('Cost of equity', rf + l * erp, 'pct', true), r('If we had no debt', rf + u * erp, 'pct')] }], say: `Business risk sets the unlevered beta. Our debt adds ${p((l - u) * erp)} to what shareholders ask for. (Tax rate 25%.)` }
  },
}

/** Cost of debt climbs as lenders get nervous; that is what bends the curve. */
export function waccAt(debt: number, unlevered: number, rf: number, tax: number): { wacc: number; ke: number; kd: number } {
  const w = debt / 100
  const kd = rf + 1.5 + 14 * w ** 3
  const ke = rf + unlevered * (1 + ((1 - tax / 100) * w) / (1 - w)) * 5.5 + 5 * Math.max(0, w - 0.4) ** 2 * 10
  return { wacc: (1 - w) * ke + w * kd * (1 - tax / 100), ke, kd }
}

const wacc: Model = {
  title: 'WACC, live',
  inputs: [i('debt', 'Debt, % of capital', 20, 0, 80, 5, 'pct'), i('beta', 'Unlevered beta', 1, 0.4, 2, 0.1, 'num'), i('rf', 'Risk-free rate', 4, 1, 7, 0.5, 'pct'), i('tax', 'Tax rate', 25, 0, 40, 5, 'pct')],
  run: ({ debt, beta, rf, tax }) => {
    const now = waccAt(debt, beta, rf, tax)
    const curve = Array.from({ length: 9 }, (_, k) => k * 10).map((d) => ({ label: `${d}%`, value: waccAt(d, beta, rf, tax).wacc, format: 'pct' as const }))
    const best = curve.reduce((a, b) => (b.value < a.value ? b : a))
    return { tables: [{ rows: [r('Cost of equity', now.ke, 'pct'), r('Cost of debt before tax', now.kd, 'pct'), r('Cost of debt after tax', now.kd * (1 - tax / 100), 'pct'), r('WACC', now.wacc, 'pct', true)] }], bars: { title: 'WACC at each level of debt', items: curve }, say: `Lowest near ${best.label} debt here. Past that, both lenders and shareholders charge more for the risk of failure than the cheap debt saves.` }
  },
}

const terminal: Model = {
  title: 'Two routes to terminal value, live',
  inputs: [i('fcf', 'Final-year free cash flow', 100, 40, 200, 10, 'money'), i('g', 'Growth forever', 2.5, 0, 5, 0.25, 'pct'), i('wacc', 'WACC', 9, 6, 14, 0.5, 'pct'), i('ebitda', 'Final-year EBITDA', 180, 80, 300, 10, 'money'), i('multiple', 'Exit multiple', 9, 4, 18, 0.5, 'x')],
  run: ({ fcf: f, g, wacc: w, ebitda, multiple }) => {
    const byGrowth = (f * (1 + g / 100)) / ((w - g) / 100), byMultiple = ebitda * multiple
    const implied = ((byMultiple * (w / 100) - f) / (byMultiple + f)) * 100
    return { tables: [{ title: 'Growth method', rows: [r('Terminal value', byGrowth, 'money', true), r('Which implies a multiple of', byGrowth / ebitda, 'x')] }, { title: 'Multiple method', rows: [r('Terminal value', byMultiple, 'money', true), r('Which implies growth of', implied, 'pct')] }], say: implied > 4 ? 'That multiple needs growth faster than the whole economy, forever. Bring it down.' : implied < 0 ? 'That multiple assumes the business shrinks forever. It may be too low.' : 'Each method checks the other. These two are telling a similar kind of story.' }
  },
}

export function dcfValue(n: { growth: number; margin: number; reinvest: number; wacc: number; g: number; mid?: boolean }) {
  let rev = 1000
  const flows: number[] = []
  for (let y = 1; y <= 5; y++) { rev *= 1 + n.growth / 100; flows.push(rev * (n.margin / 100) * 0.75 - rev * (n.reinvest / 100)) }
  const d = 1 + n.wacc / 100
  const pv = flows.map((f, k) => f / d ** (n.mid ? k + 0.5 : k + 1))
  const tv = (flows[4] * (1 + n.g / 100)) / ((n.wacc - n.g) / 100)
  const pvTv = tv / d ** (n.mid ? 4.5 : 5)
  return { pv, pvTv, ev: pv.reduce((a, b) => a + b, 0) + pvTv }
}

const dcf: Model = {
  title: 'A five-year DCF, live',
  inputs: [i('growth', 'Revenue growth', 8, 0, 25, 1, 'pct'), i('margin', 'EBIT margin', 20, 5, 40, 1, 'pct'), i('reinvest', 'Net reinvestment, % of revenue', 4, 0, 10, 0.5, 'pct'), i('wacc', 'WACC', 10, 7, 15, 0.5, 'pct'), i('g', 'Growth after year 5', 2.5, 0, 4, 0.25, 'pct')],
  run: (n) => {
    const v = dcfValue(n as never), up = dcfValue({ ...(n as never as Parameters<typeof dcfValue>[0]), wacc: n.wacc + 1 })
    const share = (v.pvTv / v.ev) * 100
    return { tables: [{ rows: [r('Value of years 1 to 5', v.ev - v.pvTv), r('Value of everything after', v.pvTv), r('Enterprise value', v.ev, 'money', true), r('Share from terminal value', share, 'pct', true), r('If WACC were 1 point higher', (up.ev / v.ev - 1) * 100, 'pct')] }], bars: { title: 'Present value by year', items: [...v.pv.map((x, k) => ({ label: `Y${k + 1}`, value: x, format: 'money' as const })), { label: 'After', value: v.pvTv, format: 'money' as const }] }, say: v.ev <= 0 ? 'This business consumes more than it earns, so it has no positive value on these assumptions.' : `${p(share)} of the value comes from years you did not forecast one by one. That is normal, and it is why the last-year assumptions deserve the most care. (Starting revenue $1,000, tax 25%.)` }
  },
}

/* ---------- M&A ---------- */

const accretion: Model = {
  title: 'Accretion and dilution, live',
  inputs: [i('price', 'Price paid', 600, 300, 1200, 25, 'money'), i('stock', 'Paid in stock', 50, 0, 100, 5, 'pct'), i('debt', 'Paid with new debt', 50, 0, 100, 5, 'pct'), i('rate', 'Interest on the debt', 6, 2, 12, 0.5, 'pct'), i('pe', 'Buyer\'s P / E', 20, 6, 40, 1, 'x'), i('synergy', 'Pre-tax synergies', 0, 0, 60, 5, 'money')],
  run: ({ price, stock, debt, rate, pe, synergy }) => {
    // Buyer: net income 200, 100 shares, EPS $2.00. Seller: net income 40. Tax 25%. Cash earns 3%.
    const s = stock, d = Math.min(debt, 100 - s), c = 100 - s - d
    const sharePrice = 2 * pe
    const newShares = (price * s) / 100 / sharePrice
    const cost = ((price * d) / 100) * (rate / 100) * 0.75 + ((price * c) / 100) * 0.03 * 0.75
    const ni = 200 + 40 + synergy * 0.75 - cost
    const eps = ni / (100 + newShares)
    const blended = (s / pe) + (d * rate * 0.75) / 100 + (c * 3 * 0.75) / 100
    const change = (eps / 2 - 1) * 100
    return { tables: [{ title: 'The quick rule', rows: [r('Seller\'s yield (40 / price)', (40 / price) * 100, 'pct'), r('Cost of paying for it', blended, 'pct')] }, { title: 'The full math', rows: [r('Mix: stock', s, 'pct'), r('Mix: debt', d, 'pct'), r('Mix: cash', c, 'pct'), r('Combined net income', ni), r('Shares (millions)', 100 + newShares, 'num'), r('New EPS, was $2.00', eps, 'perShare', true), r(change >= 0 ? 'Accretion' : 'Dilution', change, 'pct', true)] }], say: Math.abs(change) < 0.05 ? 'Break-even: the seller yields what it costs to buy.' : `${change > 0 ? 'Accretive' : 'Dilutive'}: the seller${synergy ? ', with synergies,' : ''} earns ${change > 0 ? 'more' : 'less'} than the money used to buy it costs. That says nothing yet about whether the price was right.` }
  },
}

const goodwill: Model = {
  title: 'Where goodwill comes from, live',
  inputs: [i('price', 'Price paid for the equity', 1000, 400, 1600, 50, 'money'), i('book', 'Seller\'s book equity', 500, 100, 900, 50, 'money'), i('old', 'Goodwill already in that book value', 100, 0, 300, 25, 'money'), i('ppe', 'Write-up of PP&E', 80, 0, 300, 20, 'money'), i('intang', 'New intangible assets', 120, 0, 400, 20, 'money'), i('tax', 'Tax rate', 25, 0, 40, 5, 'pct')],
  run: ({ price, book, old, ppe, intang, tax }) => {
    const dtl = ((ppe + intang) * tax) / 100
    const g = price - (book - old) - ppe - intang + dtl
    return { tables: [{ rows: [r('Price paid', price), r('Less book equity', -book), r('Plus the old goodwill, wiped out', old), r('Less PP&E write-up', -ppe), r('Less new intangibles', -intang), r('Plus new deferred tax liability', dtl), r('New goodwill', g, 'money', true)] }], say: g < 0 ? 'The price is below the fair value of what was bought. That is a bargain purchase, and the buyer books a gain.' : 'Write-ups lower goodwill, but the deferred tax they create gives some of it back. (Assumes a stock deal.)' }
  },
}

const synergies: Model = {
  title: 'Are the synergies worth the premium? Live',
  inputs: [i('premium', 'Premium paid', 300, 0, 800, 25, 'money'), i('cost', 'Yearly cost savings', 50, 0, 150, 5, 'money'), i('likely', 'Chance they arrive', 80, 20, 100, 5, 'pct'), i('spend', 'One-time cost to get them', 60, 0, 200, 10, 'money'), i('rate', 'Discount rate', 10, 7, 15, 0.5, 'pct')],
  run: ({ premium, cost, likely, spend, rate }) => {
    // Phase in 25% / 60% / 100%, then flat forever. Tax 25%.
    const full = cost * 0.75 * (likely / 100), d = 1 + rate / 100
    const pv = (full * 0.25) / d + (full * 0.6) / d ** 2 + full / (rate / 100) / d ** 2 - (spend * 0.75) / d
    return { tables: [{ rows: [r('Expected yearly savings after tax', full), r('Present value of synergies', pv, 'money', true), r('Premium paid', -premium), r('Left for the buyer', pv - premium, 'money', true)] }], say: pv >= premium ? `The seller's shareholders take ${p((premium / Math.max(pv, 1)) * 100)} of the value created before the buyer sees any.` : 'The buyer has handed over more than the deal creates. EPS might still rise, and it would still be a bad price.' }
  },
}

/* ---------- LBO ---------- */

export function irr(flows: readonly number[]): number {
  const npv = (rate: number) => flows.reduce((n, f, t) => n + f / (1 + rate) ** t, 0)
  let lo = -0.99, hi = 10
  if (npv(lo) * npv(hi) > 0) return NaN
  for (let k = 0; k < 100; k++) { const mid = (lo + hi) / 2; if (npv(mid) > 0) lo = mid; else hi = mid }
  return ((lo + hi) / 2) * 100
}

export function lboRun(n: { entry: number; leverage: number; growth: number; exit: number; years: number; rate: number }) {
  // EBITDA 100. D&A 20 = CapEx 20, tax 25%, all free cash flow repays debt.
  const price = 100 * n.entry
  const debt0 = Math.min(100 * n.leverage, price * 0.9)
  let debt = debt0, ebitda = 100, spare = 0
  for (let y = 0; y < n.years; y++) {
    ebitda *= 1 + n.growth / 100
    const flow = (ebitda - 20 - (debt * n.rate) / 100) * 0.75
    const pay = Math.min(debt, flow)
    debt -= pay
    spare += flow - pay
  }
  const equity0 = price - debt0
  const equity1 = Math.max(0, ebitda * n.exit - debt + spare)
  return { price, debt0, equity0, equity1, ebitda, net: debt - spare, moic: equity1 / equity0, irr: ((equity1 / equity0) ** (1 / n.years) - 1) * 100, fromGrowth: (ebitda - 100) * n.entry, fromMultiple: (n.exit - n.entry) * ebitda, fromDebt: debt0 - (debt - spare) }
}

const lbo: Model = {
  title: 'An LBO, live',
  inputs: [i('entry', 'Purchase multiple', 10, 6, 16, 0.5, 'x'), i('leverage', 'Debt / EBITDA', 5, 0, 8, 0.5, 'x'), i('rate', 'Interest rate', 8, 4, 14, 0.5, 'pct'), i('growth', 'EBITDA growth', 6, -10, 20, 1, 'pct'), i('exit', 'Exit multiple', 10, 6, 16, 0.5, 'x'), i('years', 'Years held', 5, 3, 7, 1, 'num')],
  run: (n) => {
    const v = lboRun(n as never)
    return { tables: [{ title: 'In', rows: [r('Purchase price', v.price), r('Debt', v.debt0), r('Sponsor equity', v.equity0, 'money', true)] }, { title: 'Out', rows: [r('Exit EBITDA', v.ebitda), r('Net debt left', v.net), r('Equity at exit', v.equity1, 'money', true), r('Multiple of money', v.moic, 'x', true), r('IRR', v.irr, 'pct', true)] }], bars: { title: 'Where the gain came from', items: [{ label: 'EBITDA growth', value: v.fromGrowth, format: 'money' }, { label: 'Multiple change', value: v.fromMultiple, format: 'money' }, { label: 'Debt paid down', value: v.fromDebt, format: 'money' }] }, say: v.equity1 === 0 ? 'The debt is worth more than the company. The equity is gone.' : v.irr >= 20 ? 'Above the 20% many sponsors look for.' : v.irr >= 0 ? 'A gain, but below the 20% many sponsors look for.' : 'The sponsor loses money.' }
  },
}

const returns: Model = {
  title: 'Multiple, time and IRR, live',
  inputs: [i('multiple', 'Multiple of money', 2.5, 0.5, 6, 0.1, 'x'), i('years', 'Years held', 5, 1, 10, 1, 'num'), i('early', 'Share paid out in year 2', 0, 0, 60, 5, 'pct')],
  run: ({ multiple, years, early }) => {
    const out = 100 * multiple
    const flows = Array.from({ length: years + 1 }, () => 0)
    flows[0] = -100
    const t = Math.min(2, years)
    flows[t] += (out * early) / 100
    flows[years] += out * (1 - early / 100)
    const rate = irr(flows)
    return { tables: [{ rows: [r('Put in', 100), r('Taken out', out), r('Multiple of money', multiple, 'x', true), r('IRR', rate, 'pct', true)] }], bars: { title: 'IRR if the same money came back in year…', items: Array.from({ length: 8 }, (_, k) => ({ label: `${k + 1}`, value: (multiple ** (1 / (k + 1)) - 1) * 100, format: 'pct' as const })) }, say: early > 0 && years > 2 ? 'Getting some money back early lifts the IRR and leaves the multiple exactly where it was.' : 'The multiple says how much. IRR says how fast.' }
  },
}

const debtCapacity: Model = {
  title: 'Can it carry the debt? Live',
  inputs: [i('leverage', 'Debt / EBITDA', 5, 1, 8, 0.5, 'x'), i('rate', 'Interest rate', 9, 4, 14, 0.5, 'pct'), i('capex', 'CapEx, % of EBITDA', 20, 0, 70, 5, 'pct'), i('drop', 'EBITDA falls by', 0, 0, 60, 5, 'pct')],
  run: ({ leverage, rate, capex, drop }) => {
    const debt = 100 * leverage, e = 100 * (1 - drop / 100), int = (debt * rate) / 100, cx = capex
    const tax = Math.max(0, (e - cx - int) * 0.25)
    const free = e - cx - int - tax
    return { tables: [{ rows: [r('EBITDA, was $100', e), r('Interest', -int), r('CapEx and tax', -(cx + tax)), r('Cash left for repayment', free, 'money', true), r('Debt / EBITDA', debt / e, 'x'), r('EBITDA / interest', e / int, 'x', true)] }], say: free < 0 ? 'It cannot pay its bills from cash flow. It needs a revolver, a waiver or new equity.' : e / int < 2 ? 'It is paying, with little room. Most lenders want EBITDA to cover interest at least twice.' : `At this pace the debt would take about ${show(debt / Math.max(free, 0.01), 'num')} years to repay from cash flow.` }
  },
}

const carry: Model = {
  title: 'How a fund splits the profit, live',
  inputs: [i('multiple', 'Fund returns', 2, 0.8, 4, 0.1, 'x'), i('years', 'Average years held', 5, 2, 8, 1, 'num'), i('hurdle', 'Preferred return', 8, 0, 12, 1, 'pct'), i('carry', 'Carried interest', 20, 10, 30, 5, 'pct')],
  run: ({ multiple, years, hurdle, carry: c }) => {
    const total = 100 * multiple, pref = 100 * ((1 + hurdle / 100) ** years - 1)
    let left = total
    const pay = (want: number) => { const x = Math.min(left, Math.max(0, want)); left -= x; return x }
    const capital = pay(100), first = pay(pref), catchUp = pay((first * c) / (100 - c))
    const lpRest = left * (1 - c / 100), gpRest = left - lpRest
    const gp = catchUp + gpRest, lp = capital + first + lpRest
    return { tables: [{ rows: [r('1. Capital returned to investors', capital), r('2. Preferred return', first), r('3. Catch-up to the manager', catchUp), r('4. The rest, to investors', lpRest), r('4. The rest, to the manager', gpRest), r('Investors in total', lp, 'money', true), r('Manager in total', gp, 'money', true)] }], say: total <= 100 ? 'Investors did not get their money back, so there is no carry.' : gp === 0 ? 'The fund made money but did not beat the preferred return. The manager earns no carry.' : `The manager has ${p((gp / (total - 100)) * 100)} of the profit.` }
  },
}

const presentValue: Model = {
  title: 'Time value, live',
  inputs: [i('flow', 'Cash each year', 100, 10, 200, 10, 'money'), i('rate', 'Discount rate', 10, 2, 20, 0.5, 'pct'), i('growth', 'Growth', 0, 0, 8, 0.5, 'pct'), i('years', 'Years', 10, 1, 40, 1, 'num')],
  run: ({ flow, rate, growth, years }) => {
    const pvs = Array.from({ length: years }, (_, k) => (flow * (1 + growth / 100) ** k) / (1 + rate / 100) ** (k + 1))
    const pv = pvs.reduce((a, b) => a + b, 0)
    const forever = rate > growth ? flow / ((rate - growth) / 100) : NaN
    return { tables: [{ rows: [r('Cash you will receive', Array.from({ length: years }, (_, k) => flow * (1 + growth / 100) ** k).reduce((a, b) => a + b, 0)), r('Worth today', pv, 'money', true), r('If it lasted forever', forever)] }], bars: { title: 'Worth today, by year received', items: pvs.slice(0, 12).map((v, k) => ({ label: `${k + 1}`, value: v, format: 'money' })) }, say: rate > growth ? `These ${years} years are ${p((pv / forever) * 100)} of the value of receiving it forever.` : 'Growth at or above the discount rate has no finite value forever. No real company does that.' }
  },
}

export const MODELS = {
  statements, 'cash-cycle': cashCycle, inventory, 'deferred-tax': deferredTax, 'operating-leverage': operatingLeverage,
  bridge, 'ev-event': evEvent, dilution, 'value-driver': valueDriver, 'leverage-multiples': leverageMultiples,
  fcf, capm, wacc, terminal, dcf, accretion, goodwill, synergies, lbo, returns, 'debt-capacity': debtCapacity, carry, 'present-value': presentValue,
} satisfies Record<string, Model>

export function findModel(key: string): Model | null {
  return Object.hasOwn(MODELS, key) ? (MODELS as Record<string, Model>)[key] : null
}

/** A model's starting values, with a lecture's own overrides where they make sense. */
export function startOf(model: Model, over: Record<string, string>): { n: Record<string, number>; pick: string } {
  const n = Object.fromEntries(model.inputs.map((x) => {
    const v = Number(over[x.key])
    return [x.key, over[x.key] !== undefined && v >= x.min && v <= x.max ? v : x.value]
  }))
  const asked = model.choice ? over[model.choice.key] : undefined
  return { n, pick: model.choice?.options.find((o) => o.value === asked)?.value ?? model.choice?.value ?? '' }
}
