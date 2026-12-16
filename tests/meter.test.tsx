import { expect, mock, test } from 'claude-code/testing'

test('colors the bar by the most used window', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  const bar = async (surface: 'terminal' | 'desktop' | 'mobile') => {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const track = await ui.find({ type: 'Box', key: 'track' })
    const fill = await ui.find({ type: 'Box', key: 'fill' })
    await ui.unmount()
    return track && fill ? { track: track.props, fill: fill.props } : undefined
  }
  const measure = (fiveHour: number, sevenDay: number) =>
    $.session.measure({
      context: { tokens: 42000, window: 200000 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: fiveHour },
        { kind: 'seven_day', percentUsed: sevenDay },
      ],
      changed: ['rateLimits'],
    })

  const cases = [
    { fiveHour: 23.5, sevenDay: 8, width: '24%', color: 'success' },
    { fiveHour: 10, sevenDay: 69.4, width: '69%', color: 'success' },
    { fiveHour: 70, sevenDay: 8, width: '70%', color: 'warning' },
    { fiveHour: 89.4, sevenDay: 8, width: '89%', color: 'warning' },
    { fiveHour: 20, sevenDay: 90, width: '90%', color: 'error' },
    { fiveHour: 104, sevenDay: 8, width: '100%', color: 'error' },
  ]
  for (const { fiveHour, sevenDay, width, color } of cases) {
    await measure(fiveHour, sevenDay)
    expect(await bar('terminal')).toEqual({
      track: expect.objectContaining({ width: '100%', height: 1, backgroundColor: 'userMessageBackground' }),
      fill: expect.objectContaining({ width, height: 1, backgroundColor: color }),
    })
    for (const surface of ['desktop', 'mobile'] as const) {
      expect(await bar(surface)).toEqual({
        track: expect.objectContaining({ width: '100%', height: 0.3, backgroundColor: 'promptBorder' }),
        fill: expect.objectContaining({ width, height: 0.3, backgroundColor: color }),
      })
    }
  }
})

test('draws no bar without a rate-limit window', async ($, on) => {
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
    expect(await ui.find({ type: 'Box', key: 'track' })).toBeUndefined()
    expect(await ui.find({ type: 'Box', key: 'fill' })).toBeUndefined()
    expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k (21%)  ·  ≈ 1.23 $ (estim.)')
    await ui.unmount()
  }
})

test('keeps the whole band when it has little room', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 75 },
      { kind: 'seven_day', percentUsed: 8 },
    ],
    changed: ['context', 'rateLimits'],
  })
  // Peu de lignes et peu de colonnes : Claude Code renvoie le texte à la ligne et fait défiler
  // le bandeau. Le plugin, lui, ne coupe rien et garde une barre en largeur relative.
  const rooms = [
    { maxRows: 1, bodyColumns: 20 },
    { maxRows: 2, bodyColumns: 30 },
    { maxRows: 3, bodyColumns: 80 },
  ]
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    for (const { maxRows, bodyColumns } of rooms) {
      const props = { maxRows, bodyColumns, scroll: { offset: 0, bodyRows: Math.max(0, maxRows - 1) } }
      const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: props as never })
      expect((await ui.find({ type: 'Text' }))?.text).toBe(
        'Contexte 42k/200k (21%)  ·  5h : 25% restant  ·  7j : 92% restant',
      )
      const thin = surface === 'terminal' ? { height: 1, backgroundColor: 'userMessageBackground' } : { height: 0.3, backgroundColor: 'promptBorder' }
      expect((await ui.find({ type: 'Box', key: 'track' }))?.props).toEqual(expect.objectContaining({ width: '100%', ...thin }))
      expect((await ui.find({ type: 'Box', key: 'fill' }))?.props).toEqual(
        expect.objectContaining({ width: '75%', height: thin.height, backgroundColor: 'warning' }),
      )
      await ui.unmount()
    }
  }
})

test('shows an exceeded spend limit as an empty, red, full bar', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  const read = async (surface: 'terminal' | 'desktop' | 'mobile') => {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const text = (await ui.find({ type: 'Text' }))?.text
    const fill = (await ui.find({ type: 'Box', key: 'fill' }))?.props
    await ui.unmount()
    return { text, fill }
  }

  // Un budget dépassé (plus de 100 %) l'emporte sur les autres fenêtres : barre pleine et rouge,
  // reste à 0 % et non négatif.
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 23.5 },
      { kind: 'spend_limit', percentUsed: 137.2 },
    ],
    changed: ['rateLimits'],
  })
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    expect(await read(surface)).toEqual({
      text: 'Contexte 42k/200k (21%)  ·  5h : 77% restant  ·  budget : 0% restant',
      fill: expect.objectContaining({ width: '100%', backgroundColor: 'error' }),
    })
  }

  // Pile à 100 % : même affichage.
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [{ kind: 'spend_limit', percentUsed: 100 }],
    changed: ['rateLimits'],
  })
  expect(await read('desktop')).toEqual({
    text: 'Contexte 42k/200k (21%)  ·  budget : 0% restant',
    fill: expect.objectContaining({ width: '100%', backgroundColor: 'error' }),
  })
})
