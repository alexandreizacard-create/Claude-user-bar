import { expect, mock, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

const NOW = Date.parse('2026-12-16T12:00:00Z')
const SURFACES = ['terminal', 'desktop', 'mobile'] as const

type On = Parameters<TestBody>[1]

const setup = (on: On) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  return mock.clock(on, { now: NOW })
}

const read = async ($: Engine, surface: (typeof SURFACES)[number]) => {
  const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
  const text = (await ui.find({ type: 'Text' }))?.text
  const fill = (await ui.find({ type: 'Box', key: 'fill' }))?.props
  await ui.unmount()
  return { text, fill }
}

const inMin = (min: number) => new Date(NOW + min * 60_000).toISOString()

test('formats the countdown at each unit boundary', async ($, on) => {
  setup(on)
  const cases = [
    { min: 59, shown: '↻59min' },
    { min: 60, shown: '↻1h00' },
    { min: 23 * 60 + 59, shown: '↻23h59' },
    { min: 24 * 60, shown: '↻1j' },
    { min: 36 * 60, shown: '↻2j' }, // 1,5 jour arrondi au-dessus
    { min: 35 * 60 + 59, shown: '↻1j' },
  ]
  for (const { min, shown } of cases) {
    await $.session.measure({
      context: { tokens: 42000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 23.5, resetsAt: inMin(min) }],
      changed: ['rateLimits'],
    })
    for (const surface of SURFACES) {
      expect((await read($, surface)).text).toBe(`Contexte 42k/200k (21%)  ·  5h : 77% restant ${shown}`)
    }
  }
})

test('gives each window its own countdown', async ($, on) => {
  setup(on)
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 23.5, resetsAt: inMin(130) },
      { kind: 'seven_day', percentUsed: 8, resetsAt: inMin(4 * 1440) },
      { kind: 'spend_limit', percentUsed: 40 }, // sans date : pas de flèche
    ],
    changed: ['rateLimits'],
  })
  for (const surface of SURFACES) {
    expect((await read($, surface)).text).toBe(
      'Contexte 42k/200k (21%)  ·  5h : 77% restant ↻2h10  ·  7j : 92% restant ↻4j  ·  budget : 60% restant',
    )
  }
})

test('rounds the share left and the bar width', async ($, on) => {
  setup(on)
  const cases = [
    { used: 0, left: '100%', width: '0%' },
    { used: 0.4, left: '100%', width: '0%' },
    { used: 0.5, left: '100%', width: '1%' }, // 99,5 % restant arrondi à 100, 0,5 % utilisé arrondi à 1
    { used: 49.5, left: '51%', width: '50%' },
    { used: 99.6, left: '0%', width: '100%' },
  ]
  for (const { used, left, width } of cases) {
    await $.session.measure({
      context: { tokens: 42000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: used }],
      changed: ['rateLimits'],
    })
    for (const surface of SURFACES) {
      const { text, fill } = await read($, surface)
      expect(text).toBe(`Contexte 42k/200k (21%)  ·  5h : ${left} restant`)
      expect(fill).toEqual(expect.objectContaining({ width }))
    }
  }
})

test('tells an empty context from an unknown one', async ($, on) => {
  setup(on)
  await $.session.measure({ context: { tokens: 0, window: 200000 }, rateLimits: [], changed: ['context'] })
  expect((await read($, 'desktop')).text).toBe('Contexte 0/200k (0%)')
  await $.session.measure({ context: { window: 200000 }, rateLimits: [], changed: ['context'] })
  expect((await read($, 'desktop')).text).toBeUndefined()
})

test('draws nothing when no figure is known', async ($, on) => {
  setup(on)
  await $.session.measure({ context: { window: 200000 }, rateLimits: [], changed: ['context'] })
  for (const surface of SURFACES) {
    expect(await read($, surface)).toEqual({ text: undefined, fill: undefined })
  }
})

test('formats the cost to the cent', async ($, on) => {
  setup(on)
  const cases = [
    { usd: 0, shown: '≈ 0.00 $ (estim.)' },
    { usd: 0.004, shown: '≈ 0.00 $ (estim.)' },
    { usd: 0.005, shown: '≈ 0.01 $ (estim.)' },
    { usd: 123.456, shown: '≈ 123.46 $ (estim.)' },
  ]
  for (const { usd, shown } of cases) {
    await $.session.measure({ context: { window: 200000 }, rateLimits: [], cost: { usd }, changed: ['cost'] })
    for (const surface of SURFACES) {
      expect((await read($, surface)).text).toBe(shown)
    }
  }
})

test('follows the windows as they come and go', async ($, on) => {
  setup(on)
  const context = { tokens: 42000, window: 200000 }
  await $.session.measure({ context, rateLimits: [{ kind: 'five_hour', percentUsed: 75 }], cost: { usd: 2 }, changed: ['rateLimits'] })
  expect(await read($, 'desktop')).toEqual({
    text: 'Contexte 42k/200k (21%)  ·  5h : 25% restant',
    fill: expect.objectContaining({ width: '75%', backgroundColor: 'warning' }),
  })
  // Les fenêtres disparaissent : la barre s'en va et le coût revient.
  await $.session.measure({ context, rateLimits: [], cost: { usd: 2 }, changed: ['rateLimits'] })
  expect(await read($, 'desktop')).toEqual({ text: 'Contexte 42k/200k (21%)  ·  ≈ 2.00 $ (estim.)', fill: undefined })
})

test('lets a measure override what the session start read', async ($, on) => {
  setup(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { tokens: 42000, window: 200000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 23.5 }] },
  }))
  await $.session.start({ cwd: '/projet', surface: 'terminal', isInteractive: true })
  expect((await read($, 'desktop')).text).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant')
  await $.session.measure({
    context: { tokens: 90000, window: 200000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 92 }],
    changed: ['context', 'rateLimits'],
  })
  expect(await read($, 'desktop')).toEqual({
    text: 'Contexte 90k/200k (45%)  ·  5h : 8% restant',
    fill: expect.objectContaining({ width: '92%', backgroundColor: 'error' }),
  })
})
