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
    expect(t?.text).toBe('Contexte 42k/200k  ·  5h  ·  7j')
    await ui.unmount()
  }
})

test('shows the context fill', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  const line = async (surface: 'terminal' | 'desktop' | 'mobile') => {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const t = await ui.find({ type: 'Text' })
    await ui.unmount()
    return t?.text
  }

  const cases = [
    { tokens: 42000, window: 200000, shown: 'Contexte 42k/200k' },
    { tokens: 43000, window: 200000, shown: 'Contexte 43k/200k' }, // 43 000 arrondi en k
    { tokens: 500, window: 200000, shown: 'Contexte 500/200k' }, // moins de 1000 : nombre brut
    { tokens: 1499, window: 200000, shown: 'Contexte 1k/200k' },
    { tokens: 1500, window: 200000, shown: 'Contexte 2k/200k' },
    { tokens: 107725, window: 1000000, shown: 'Contexte 108k/1M' },
    { tokens: 999_499, window: 1000000, shown: 'Contexte 999k/1M' },
    { tokens: 999_500, window: 1000000, shown: 'Contexte 1M/1M' }, // 1000k arrondi passe en M
    { tokens: 1_250_000, window: 2000000, shown: 'Contexte 1.3M/2M' },
    { tokens: 200000, window: 200000, shown: 'Contexte 200k/200k' },
  ]
  for (const { tokens, window, shown } of cases) {
    await $.session.measure({ context: { tokens, window }, rateLimits: [], changed: ['context'] })
    for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
      expect(await line(surface)).toBe(shown)
    }
  }

  // Avant la première réponse, le remplissage est inconnu : pas de partie « Contexte ».
  await $.session.measure({
    context: { window: 200000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 23.5 }],
    changed: ['context', 'rateLimits'],
  })
  expect(await line('desktop')).toBe('5h')
})

test('labels each rate-limit window', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  const line = async (surface: 'terminal' | 'desktop' | 'mobile') => {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const t = await ui.find({ type: 'Text' })
    await ui.unmount()
    return t?.text
  }

  // Sans remplissage du contexte, la ligne ne montre que les fenêtres, dans l'ordre reçu.
  await $.session.measure({
    context: { window: 200000 },
    rateLimits: [
      { kind: 'seven_day', percentUsed: 8 },
      { kind: 'five_hour', percentUsed: 23.5 },
      { kind: 'spend_limit', percentUsed: 40 },
      { kind: 'seven_day_opus', percentUsed: 12 }, // genre inconnu : nom brut
    ],
    changed: ['rateLimits'],
  })
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    expect(await line(surface)).toBe(
      '7j  ·  5h  ·  budget  ·  seven_day_opus',
    )
  }

  // Une limite de dépense dépassée (plus de 100 % utilisés) n'affiche pas de reste négatif.
  await $.session.measure({
    context: { window: 200000 },
    rateLimits: [{ kind: 'spend_limit', percentUsed: 112.5 }],
    changed: ['rateLimits'],
  })
  expect(await line('desktop')).toBe('budget')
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
    expect(t?.text).toBe('Contexte 42k/200k  ·  ≈ 1.23 $ (estim.)')
    await ui.unmount()
  }
})

test('hides the cost on a subscription', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  const line = async (surface: 'terminal' | 'desktop' | 'mobile') => {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const t = await ui.find({ type: 'Text' })
    await ui.unmount()
    return t?.text
  }
  const context = { tokens: 42000, window: 200000 }

  // Hors abonnement, le coût s'affiche…
  await $.session.measure({ context, rateLimits: [], cost: { usd: 3.5 }, changed: ['context', 'cost'] })
  expect(await line('desktop')).toBe('Contexte 42k/200k  ·  ≈ 3.50 $ (estim.)')

  // …et disparaît dès qu'une fenêtre d'abonnement est connue, même si le coût continue de monter.
  await $.session.measure({
    context,
    rateLimits: [
      { kind: 'five_hour', percentUsed: 23.5 },
      { kind: 'seven_day', percentUsed: 8 },
    ],
    cost: { usd: 4.2 },
    changed: ['rateLimits', 'cost'],
  })
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const text = await line(surface)
    expect(text).toBe('Contexte 42k/200k  ·  5h  ·  7j')
    expect(text).not.toContain('$')
  }

  // Une seule fenêtre suffit à masquer le coût.
  await $.session.measure({
    context,
    rateLimits: [{ kind: 'seven_day', percentUsed: 8 }],
    cost: { usd: 4.2 },
    changed: ['rateLimits'],
  })
  expect(await line('mobile')).toBe('Contexte 42k/200k  ·  7j')
})
