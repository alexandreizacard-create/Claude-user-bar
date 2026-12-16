import { expect, mock, test } from 'claude-code/testing'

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
    { min: 4 * 1440, shown: '↻96h00' },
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
    { resetsAt: at(-3 * 3_600_000), shown: 'remis à zéro' }, // dépassée depuis 3 h
    { resetsAt: at(-60_000), shown: 'remis à zéro' }, // dépassée depuis 1 min
    { resetsAt: at(0), shown: 'remis à zéro' }, // pile maintenant
    { resetsAt: at(29_000), shown: '77% restant ↻1min' }, // moins d'une demi-minute
    { resetsAt: at(31_000), shown: '77% restant ↻1min' }, // plus d'une demi-minute
  ]
  for (const { resetsAt, shown } of cases) {
    await measure(resetsAt)
    for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
      expect(await line(surface)).toBe(`Contexte 42k/200k (21%)  ·  5h : ${shown}`)
    }
  }

  // Sans nouvelle mesure, l'horloge qui passe l'heure de remise à zéro ne fait pas descendre sous zéro.
  await measure(at(2 * 60_000))
  expect(await line('desktop')).toBe('Contexte 42k/200k (21%)  ·  5h : 77% restant ↻2min')
  await clock.advance(10 * 60_000)
  expect(await line('desktop')).toBe('Contexte 42k/200k (21%)  ·  5h : remis à zéro')
})
