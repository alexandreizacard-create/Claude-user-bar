import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Usage } from '../types'

const usage = atom({ plugin: 'usage-bar', key: 'usage' } as const, null)

const LABELS: Record<string, string> = { five_hour: '5h', seven_day: '7j', spend_limit: 'budget' }

const k = (n: number) => {
  if (n < 1000) return `${n}`
  if (Math.round(n / 1000) < 1000) return `${Math.round(n / 1000)}k`
  return `${Math.round(n / 100_000) / 10}M`
}

const resetIn = (now: number, iso?: string) => {
  if (!iso) return ''
  const min = Math.max(1, Math.ceil((Date.parse(iso) - now) / 60000))
  if (min >= 60) return ` ↻${Math.round(min / 60)}h`
  return ` ↻${min}min`
}

type Measure = {
  context: { tokens?: number; window: number }
  rateLimits: Usage['limits']
  cost?: { usd: number }
}

const snapshot = (m: Measure): Usage => ({
  tokens: m.context.tokens ?? null,
  window: m.context.window,
  limits: m.rateLimits.map(r => ({ kind: r.kind, percentUsed: r.percentUsed, resetsAt: r.resetsAt })),
  usd: m.cost?.usd ?? null,
})

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const m = await $.session.usage()
    await update($, usage, () => snapshot(m))
    return result
  })

  on('session.measure', async ($, e, next) => {
    await update($, usage, () => snapshot(e))
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const u = await read($, usage)
    if (u === null || e.props.hasSurvey) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const now = await $.clock.now()
    const terminal = e.surface === 'terminal'

    const parts: string[] = []
    if (u.tokens !== null) {
      parts.push(`Contexte ${k(u.tokens)}/${k(u.window)} (${Math.round((u.tokens / u.window) * 100)}%)`)
    }
    const isReset = (l: Usage['limits'][number]) => l.resetsAt !== undefined && Date.parse(l.resetsAt) <= now
    for (const l of u.limits) {
      if (isReset(l)) {
        parts.push(`${LABELS[l.kind] ?? l.kind} : remis à zéro`)
        continue
      }
      const left = Math.max(0, Math.round(100 - l.percentUsed))
      // Le compte à rebours remplace le pourcentage ; sans heure de remise à zéro, on garde le pourcentage.
      parts.push(`${LABELS[l.kind] ?? l.kind} :${l.resetsAt ? resetIn(now, l.resetsAt) : ` ${left}%`}`)
    }
    if (u.usd !== null && u.limits.length === 0) parts.push(`≈ ${u.usd.toFixed(2)} $ (estim.)`)
    if (parts.length === 0) return next(e)

    // Barre fine : la fenêtre la plus entamée.
    const worst = u.limits.reduce<number | null>((w, l) => {
      const used = isReset(l) ? 0 : l.percentUsed
      return w === null || used > w ? used : w
    }, null)
    const pct = Math.min(100, Math.max(0, Math.round(worst ?? 0)))
    const color = pct >= 90 ? 'error' : pct >= 70 ? 'warning' : 'success'

    return (
      <Box flexDirection="column" gap="xs">
        <Text dimColor>{parts.join('  ·  ')}</Text>
        {worst !== null && (
          <Box key="track" width="100%" height={terminal ? 1 : 0.3} backgroundColor={terminal ? 'userMessageBackground' : 'promptBorder'}>
            <Box key="fill" width={`${pct}%`} height={terminal ? 1 : 0.3} backgroundColor={color} />
          </Box>
        )}
      </Box>
    )
  })
}
