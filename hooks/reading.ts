// What the band and the /actvt pane show, read from Actvt's own MCP server.
// Pure functions only: the hooks in register.tsx do the calls and drawing.

export type Limit = { provider: string; window: string; usedPercent: number; resetsAt?: string }
export type Live = { agentKind: string; title?: string; projectPath?: string }
export type Host = { name: string; error?: string; sessions: number; waiting: number }

export type Reading = {
  // Nothing answered: Actvt is closed, its MCP server is off, or this isn't its Mac.
  isDown: boolean
  cpu?: number
  gpu?: number
  pressure?: string
  isThrottling?: boolean
  live?: Live[]
  hosts?: Host[]
  limits?: Limit[]
  spend?: { costUSD: number; unpriced: number; waitSeconds?: number }
}

// Actvt sends every array of objects as `{fields, rows}` (MCPReply.columnar);
// this puts the objects back, inside out.
export function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode)
  if (value === null || typeof value !== 'object') return value
  const o = value as Record<string, unknown>
  const keys = Object.keys(o)
  if (keys.length === 2 && Array.isArray(o.fields) && Array.isArray(o.rows)) {
    const fields = o.fields as string[]
    return (o.rows as unknown[][]).map(row =>
      Object.fromEntries(fields.map((f, i) => [f, decode(row[i])])),
    )
  }
  return Object.fromEntries(keys.map(k => [k, decode(o[k])]))
}

// A tool's reply as JSON, or undefined for an error or a reply that isn't JSON.
export function parse(result: { content?: { type?: string; text?: string }[]; isError?: boolean }): any {
  if (result.isError) return undefined
  const text = (result.content ?? []).map(b => b.text ?? '').join('')
  try {
    return decode(JSON.parse(text))
  } catch {
    return undefined
  }
}

const rows = (v: any): any[] => (Array.isArray(v) ? v : Array.isArray(v?.items) ? v.items : [])

export function toReading(r: {
  snapshot?: any
  thermal?: any
  live?: any
  remote?: any
  limits?: any
  activity?: any
}): Reading {
  const isDown = Object.values(r).every(v => v === undefined)
  const reading: Reading = { isDown }
  const s = r.snapshot
  if (s) {
    const cpuIdle = s.cpu?.usage?.idle
    if (typeof cpuIdle === 'number') reading.cpu = 100 - cpuIdle
    if (typeof s.gpu?.usage?.active === 'number') reading.gpu = s.gpu.usage.active
    if (typeof s.memory?.pressure === 'string') reading.pressure = s.memory.pressure
  }
  if (typeof r.thermal?.isThrottling === 'boolean') reading.isThrottling = r.thermal.isThrottling
  if (r.live) {
    reading.live = rows(r.live).map(x => ({
      agentKind: String(x.agentKind ?? 'agent'),
      title: x.title ?? undefined,
      projectPath: x.projectPath ?? undefined,
    }))
  }
  if (r.remote) {
    reading.hosts = rows(r.remote).map(h => {
      const sessions = rows(h.sessions)
      return {
        name: String(h.hostname ?? h.host),
        error: h.error ?? undefined,
        sessions: sessions.filter(x => x.activity).length,
        waiting: sessions.filter(x => x.activity === 'needsUser').length,
      }
    })
  }
  if (r.limits) {
    reading.limits = rows(r.limits).flatMap(p =>
      p.state !== 'ok'
        ? []
        : (['session', 'weekly'] as const)
            .filter(w => typeof p[w]?.usedPercent === 'number')
            .map(w => ({
              provider: String(p.provider),
              // The window's own name, not its slot: Codex's session slot is weekly on some plans, 30 days on Free.
              window: typeof p[w].name === 'string' ? p[w].name : w,
              usedPercent: p[w].usedPercent,
              resetsAt: p[w].resetsAt ?? undefined,
            })),
    )
  }
  const today = rows(r.activity).at(-1)
  if (today) {
    reading.spend = {
      costUSD: Number(today.costUSD ?? 0),
      unpriced: Number(today.unpricedSessionCount ?? 0),
      waitSeconds: typeof today.waitSeconds === 'number' ? today.waitSeconds : undefined,
    }
  }
  return reading
}

// Keys are Actvt's wire values: AgentKind's raw values and its limit window names.
const AGENT: Record<string, string> = { claudeCode: 'Claude Code', codexCLI: 'Codex', cursor: 'Cursor', pi: 'pi' }
const PROVIDER: Record<string, string> = { claudeCode: 'Claude', codexCLI: 'Codex' }
const WINDOW: Record<string, string> = { session: '5h', weekly: 'week', monthly: 'month' }

export const agentName = (kind: string) => AGENT[kind] ?? kind
export const providerName = (p: string) => PROVIDER[p] ?? p
export const windowName = (w: string) => WINDOW[w] ?? w
export const pct = (n: number) => `${Math.round(n)}%`
export const minutes = (s: number) => (s < 3600 ? `${Math.round(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`)

export function money(spend: NonNullable<Reading['spend']>): string {
  if (spend.costUSD === 0 && spend.unpriced > 0) return 'cost unknown today'
  const sum = `$${spend.costUSD.toFixed(2)} today`
  return spend.unpriced > 0 ? `${sum} (${spend.unpriced} unpriced)` : sum
}

// One count per agent kind: "2 Claude Code, 1 Codex".
export function liveCounts(live: Live[]): string {
  const n = new Map<string, number>()
  for (const x of live) n.set(x.agentKind, (n.get(x.agentKind) ?? 0) + 1)
  return [...n].map(([k, c]) => `${c} ${agentName(k)}`).join(', ')
}
