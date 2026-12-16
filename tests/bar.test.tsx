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
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    expect(await ui.find({ type: 'Text' })).toBeUndefined()
    expect(await ui.find({ type: 'Box', key: 'track' })).toBeUndefined()
    expect(await ui.find({ type: 'Box', key: 'fill' })).toBeUndefined()
    await ui.unmount()
  }
})

test('fills the band at session start, before any measure', async ($, on) => {
  mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { tokens: 42000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 23.5 }],
    },
  }))
  await $.session.start({ cwd: '/projet', surface: 'terminal', isInteractive: true })
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant')
    expect(await ui.find({ type: 'Box', key: 'fill' })).toBeDefined()
    await ui.unmount()
  }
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

test('shows the context fill and its percentage', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  const line = async (surface: 'terminal' | 'desktop' | 'mobile') => {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const t = await ui.find({ type: 'Text' })
    await ui.unmount()
    return t?.text
  }

  const cases = [
    { tokens: 42000, window: 200000, shown: 'Contexte 42k/200k (21%)' },
    { tokens: 43000, window: 200000, shown: 'Contexte 43k/200k (22%)' }, // 21,5 % arrondi au-dessus
    { tokens: 500, window: 200000, shown: 'Contexte 500/200k (0%)' }, // moins de 1000 : nombre brut
    { tokens: 1499, window: 200000, shown: 'Contexte 1k/200k (1%)' },
    { tokens: 1500, window: 200000, shown: 'Contexte 2k/200k (1%)' },
    { tokens: 107725, window: 1000000, shown: 'Contexte 108k/1000k (11%)' },
    { tokens: 200000, window: 200000, shown: 'Contexte 200k/200k (100%)' },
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
  expect(await line('desktop')).toBe('5h : 77% restant')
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
      '7j : 92% restant  ·  5h : 77% restant  ·  budget : 60% restant  ·  seven_day_opus : 88% restant',
    )
  }

  // Une limite de dépense dépassée (plus de 100 % utilisés) n'affiche pas de reste négatif.
  await $.session.measure({
    context: { window: 200000 },
    rateLimits: [{ kind: 'spend_limit', percentUsed: 112.5 }],
    changed: ['rateLimits'],
  })
  expect(await line('desktop')).toBe('budget : 0% restant')
})

test('gives the band up while a survey holds it', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 23.5 }],
    changed: ['context', 'rateLimits'],
  })
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    for (const hasSurvey of [true, false]) {
      const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: { hasSurvey } as never })
      const text = (await ui.find({ type: 'Text' }))?.text
      const fill = await ui.find({ type: 'Box', key: 'fill' })
      await ui.unmount()
      if (hasSurvey) {
        expect(text).toBeUndefined()
        expect(fill).toBeUndefined()
      } else {
        expect(text).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant')
        expect(fill).toBeDefined()
      }
    }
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
  expect(await line('desktop')).toBe('Contexte 42k/200k (21%)  ·  ≈ 3.50 $ (estim.)')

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
    expect(text).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant  ·  7j : 92% restant')
    expect(text).not.toContain('$')
  }

  // Une seule fenêtre suffit à masquer le coût.
  await $.session.measure({
    context,
    rateLimits: [{ kind: 'seven_day', percentUsed: 8 }],
    cost: { usd: 4.2 },
    changed: ['rateLimits'],
  })
  expect(await line('mobile')).toBe('Contexte 42k/200k (21%)  ·  7j : 92% restant')
})

test('redraws a mounted band after each measure', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    // Le bandeau reste monté : c'est la mesure seule qui doit le redessiner.
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const text = async () => (await ui.find({ type: 'Text' }))?.text
    const fill = async () => (await ui.find({ type: 'Box', key: 'fill' }))?.props

    await $.session.measure({
      context: { tokens: 42000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 23.5 }],
      changed: ['context', 'rateLimits'],
    })
    expect(await text()).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant')
    expect(await fill()).toEqual(expect.objectContaining({ width: '24%', backgroundColor: 'success' }))

    await $.session.measure({
      context: { tokens: 150000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 91 }],
      changed: ['context', 'rateLimits'],
    })
    expect(await text()).toBe('Contexte 150k/200k (75%)  ·  5h : 9% restant')
    expect(await fill()).toEqual(expect.objectContaining({ width: '91%', backgroundColor: 'error' }))

    await ui.unmount()
  }
})

test('keeps drawing while the band is collapsed', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 75 }],
    changed: ['context', 'rateLimits'],
  })
  // Replié, le bandeau n'est plus visible, mais le plugin doit continuer à donner son contenu :
  // c'est Claude Code qui le masque, et le déplier doit le montrer à jour sans attendre.
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    for (const isCollapsed of [true, false]) {
      const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: { isCollapsed } as never })
      expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k (21%)  ·  5h : 25% restant')
      expect((await ui.find({ type: 'Box', key: 'fill' }))?.props).toEqual(
        expect.objectContaining({ width: '75%', backgroundColor: 'warning' }),
      )
      await ui.unmount()
    }
  }
})

test('draws the same band when it has the keyboard', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 75 }],
    changed: ['context', 'rateLimits'],
  })
  // Le bandeau n'a rien d'interactif : qu'il ait le clavier ou non, il montre la même chose,
  // et aucun bouton ni champ n'y apparaît.
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    for (const isFocused of [true, false, undefined]) {
      const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: { isFocused } as never })
      expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k (21%)  ·  5h : 25% restant')
      expect((await ui.find({ type: 'Box', key: 'fill' }))?.props).toEqual(
        expect.objectContaining({ width: '75%', backgroundColor: 'warning' }),
      )
      expect(await ui.findAll({ type: 'Button' })).toHaveLength(0)
      expect(await ui.findAll({ type: 'Input' })).toHaveLength(0)
      await ui.unmount()
    }
  }
})

test("draws the same band under an agent's transcript", async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  await $.session.measure({
    context: { tokens: 42000, window: 200000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 75 }],
    changed: ['context', 'rateLimits'],
  })
  // Les chiffres sont ceux de la session (limites du compte, contexte de la conversation
  // principale) : la vue d'un agent, remontée ou non, ne change ni le contenu ni la taille.
  const views = [
    {},
    { isScrolledBack: true },
    { agentId: 'agent-1' },
    { agentId: 'agent-1', isScrolledBack: false },
    { agentId: 'agent-1', isScrolledBack: true },
  ]
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    for (const view of views) {
      const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: { view } as never })
      expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k (21%)  ·  5h : 25% restant')
      expect((await ui.find({ type: 'Box', key: 'track' }))?.props).toEqual(
        expect.objectContaining({ width: '100%', height: surface === 'terminal' ? 1 : 0.3 }),
      )
      expect((await ui.find({ type: 'Box', key: 'fill' }))?.props).toEqual(
        expect.objectContaining({ width: '75%', backgroundColor: 'warning' }),
      )
      await ui.unmount()
    }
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
      expect((await ui.find({ type: 'Box', key: 'track' }))?.props).toEqual(expect.objectContaining({ width: '100%' }))
      expect((await ui.find({ type: 'Box', key: 'fill' }))?.props).toEqual(
        expect.objectContaining({ width: '75%', backgroundColor: 'warning' }),
      )
      await ui.unmount()
    }
  }
})

test('never counts down below zero once a reset is past', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  const clock = mock.clock(on, { now: Date.parse('2026-12-16T12:00:00Z') })
  const at = (ms: number) => new Date(clock.now() + ms).toISOString()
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
    { resetsAt: at(-3 * 3_600_000), shown: '↻0min' }, // dépassée depuis 3 h
    { resetsAt: at(-60_000), shown: '↻0min' }, // dépassée depuis 1 min
    { resetsAt: at(0), shown: '↻0min' }, // pile maintenant
    { resetsAt: at(29_000), shown: '↻0min' }, // moins d'une demi-minute
    { resetsAt: at(31_000), shown: '↻1min' }, // plus d'une demi-minute
  ]
  for (const { resetsAt, shown } of cases) {
    await measure(resetsAt)
    for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
      expect(await line(surface)).toBe(`Contexte 42k/200k (21%)  ·  5h : 77% restant ${shown}`)
    }
  }

  // Sans nouvelle mesure, l'horloge qui passe l'heure de remise à zéro ne fait pas descendre sous zéro.
  await measure(at(2 * 60_000))
  expect(await line('desktop')).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant ↻2min')
  await clock.advance(10 * 60_000)
  expect(await line('desktop')).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant ↻0min')
})
