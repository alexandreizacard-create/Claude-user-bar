export type Usage = {
  tokens: number | null
  window: number
  limits: { kind: string; percentUsed: number; resetsAt?: string }[]
  usd: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'usage-bar': { usage: Usage | null }
  }
}
