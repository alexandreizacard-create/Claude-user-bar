import { expect, test } from 'claude-code/testing'

test('shows context and credits left', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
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
  // 20 s de marge : l'arrondi à la minute absorbe le temps d'exécution du test.
  const inMin = (min: number) => new Date(Date.now() + min * 60_000 + 20_000).toISOString()
  const cases = [
    { resetsAt: inMin(45), shown: '↻45min' },
    { resetsAt: inMin(2 * 60 + 10), shown: '↻2h10' },
    { resetsAt: inMin(60 + 5), shown: '↻1h05' },
    { resetsAt: inMin(4 * 1440), shown: '↻4j' },
  ]
  for (const { resetsAt, shown } of cases) {
    await $.session.measure({
      context: { tokens: 42000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 23.5, resetsAt }],
      changed: ['rateLimits'],
    })
    for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
      const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
      const t = await ui.find({ type: 'Text' })
      expect(t?.text).toBe(`Contexte 42k/200k (21%)  ·  5h : 77% restant ${shown}`)
      await ui.unmount()
    }
  }
})
