import { expect, mock, test } from 'claude-code/testing'

test('nothing before the first measure', async $ => {
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    expect(await ui.find({ type: 'Text' })).toBeUndefined()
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
    expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k  ·  5h')
    await ui.unmount()
  }
})

test('redraws a mounted band after each measure', async ($, on) => {
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.clock(on)
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    // Le bandeau reste monté : c'est la mesure seule qui doit le redessiner.
    const ui = await $.ui.mount({ plugin: 'usage-bar', surface, component: 'AbovePrompt', props: {} as never })
    const text = async () => (await ui.find({ type: 'Text' }))?.text

    await $.session.measure({
      context: { tokens: 42000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 23.5 }],
      changed: ['context', 'rateLimits'],
    })
    expect(await text()).toBe('Contexte 42k/200k  ·  5h')

    await $.session.measure({
      context: { tokens: 150000, window: 200000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 91 }],
      changed: ['context', 'rateLimits'],
    })
    expect(await text()).toBe('Contexte 150k/200k  ·  5h')

    await ui.unmount()
  }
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
      await ui.unmount()
      if (hasSurvey) {
        expect(text).toBeUndefined()
      } else {
        expect(text).toBe('Contexte 42k/200k  ·  5h')
      }
    }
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
      expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k  ·  5h')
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
      expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k  ·  5h')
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
      expect((await ui.find({ type: 'Text' }))?.text).toBe('Contexte 42k/200k  ·  5h')
      await ui.unmount()
    }
  }
})
