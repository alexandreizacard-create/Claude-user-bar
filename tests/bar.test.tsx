import { expect, mock, test } from 'claude-code/testing'

test('shows context and credits left', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 23.5 },
      { kind: 'seven_day', percentUsed: 8 },
    ],
    cost: { usd: 0.42 },
    changed: ['context', 'rateLimits'],
  })
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const t = await ui.find({ type: 'Text' })
    expect(t?.text).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant  ·  7j : 92% restant')
    await ui.unmount()
  }
})

test('nothing before the first measure', async $ => {
  const ui = await $.ui.mount({ plugin: 'usage-bar', surface: 'desktop', component: 'AbovePrompt', props: {} as never })
  expect(await ui.find({ type: 'Text' })).toBeUndefined()
  await ui.unmount()
})

test('shows the estimated cost off a subscription', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [],
    cost: { usd: 1.234 },
    changed: ['context', 'cost'],
  })
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const t = await ui.find({ type: 'Text' })
    expect(t?.text).toBe('Contexte 42k/200k (21%)  ·  ≈ 1.23 $ (estim.)')
    await ui.unmount()
  }
})

test('shows the time left before each window resets', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  const clock = mock.clock(on, { now: Date.parse('2026-12-16T12:00:00Z') })
  const inMin = (min: number) => new Date(clock.now() + min * 60_000).toISOString()
  const line = async (surface: 'terminal' | 'desktop' | 'mobile') => {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const t = await ui.find({ type: 'Text' })
    await ui.unmount()
    return t?.text
  }
  const measure = (resetsAt: string) =>
    $.session.measure({
      context: { tokens: 42000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 23.5, resetsAt }],
      changed: ['rateLimits'],
    })

  const cases = [
    { min: 45, shown: '↻45min' },
    { min: 2 * 60 + 10, shown: '↻2h10' },
    { min: 60 + 5, shown: '↻1h05' },
    { min: 4 * 1440, shown: '↻4j' },
  ]
  for (const { min, shown } of cases) {
    await measure(inMin(min))
    for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
      expect(await line(surface)).toBe(`Contexte 42k/200k (21%)  ·  5h : 77% restant ${shown}`)
    }
  }

  // Le compte à rebours suit l'horloge du moteur.
  await measure(inMin(2 * 60 + 10))
  await clock.advance(10 * 60_000)
  expect(await line('desktop')).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant ↻2h00')
})
