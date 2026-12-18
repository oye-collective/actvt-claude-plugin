// The Actvt band above the prompt, and /actvt for the detail.
// Reads only this plugin's own `actvt` MCP server, the Actvt app on this Mac:
// no other network, no model calls. A row the license doesn't cover is left
// out, because Actvt doesn't announce tools a license can't call.
import type { EngineInterface, Register } from 'claude-code'

import {
  type Reading,
  agentName,
  liveCounts,
  minutes,
  money,
  parse,
  pct,
  providerName,
  toReading,
  windowName,
} from './reading'

const SERVER = 'actvt'
const PANE = 'actvt'
const EVERY_MS = 30_000
// Plan limits on the app's own 5-minute clock: Actvt asks the providers again
// for any read of agent_usage_limits more than 60 s after its last request.
const LIMITS_EVERY_MS = 300_000

let reading: Reading | undefined
// The latest plan-limits read, shared by every refresh until it is due again.
let limits: Promise<unknown> = Promise.resolve(undefined)
let limitsAt = -Infinity
// 'unknown' on a build without $.session.info (2.1.278 runs mods but lacks it).
let platform: 'macos' | 'other' | 'unknown' = 'unknown'

async function refresh($: EngineInterface) {
  const connected = await $.mcp.connect(SERVER).catch(() => undefined)
  const server = connected?.isConnected ? connected.server : undefined
  const call = (tool: string, args?: Record<string, unknown>) =>
    server
      ? $.mcp.call(server, tool, args).then(parse, () => undefined)
      : Promise.resolve(undefined)
  if (Date.now() - limitsAt >= LIMITS_EVERY_MS) {
    limitsAt = Date.now()
    limits = call('agent_usage_limits').then(reply => {
      if (reply === undefined) limitsAt = -Infinity
      return reply
    })
  }
  const [snapshot, thermal, live, remote, limitsReply, activity] = await Promise.all([
    call('system_metrics_snapshot'),
    call('system_thermal_current'),
    call('agent_sessions_query', { onlyLive: true, limit: 50 }),
    call('agent_remote_sessions'),
    limits,
    call('agent_recent_activity', { days: 1 }),
  ])
  reading = toReading({ snapshot, thermal, live, remote, limits: limitsReply, activity })
  $.ui.invalidate('ui.render')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'actvt',
      description: "Your Mac's load, running agents, plan limits and today's spend, from Actvt",
    })
    try {
      platform = (await $.session.info()).platform === 'macos' ? 'macos' : 'other'
    } catch {
      platform = 'unknown'
    }
    if (platform === 'macos') {
      void refresh($)
      $.clock.every(EVERY_MS, () => refresh($))
    }
    return next(e)
  })

  on('command.run', { command: 'actvt' }, async $ => {
    if (platform === 'other') return { text: 'Actvt runs on macOS; this session is on another system.' }
    if (platform === 'unknown') return { text: 'The Actvt band needs a newer Claude Code: run claude update.' }
    await refresh($)
    await $.ui.open({ id: PANE, title: 'Actvt', focus: true, closeOnEscape: true })
    return { text: 'Actvt opened. Esc closes it.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (platform !== 'macos' || !reading || e.props.isCollapsed) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const r = reading

    if (r.isDown) {
      return (
        <Text dimColor wrap="truncate-end">
          Actvt isn't answering. Open it and turn on Settings › MCP to see your Mac and agents here.
        </Text>
      )
    }

    const mac = [
      r.cpu !== undefined && `CPU ${pct(r.cpu)}`,
      r.gpu !== undefined && `GPU ${pct(r.gpu)}`,
      r.pressure && `memory ${r.pressure}`,
    ].filter(Boolean)
    const hosts = r.hosts ?? []
    const waiting = hosts.reduce((n, h) => n + h.waiting, 0)
    const agents = [
      r.live && r.live.length > 0 && `${liveCounts(r.live)} running`,
      hosts.length > 0 && `${hosts.reduce((n, h) => n + h.sessions, 0)} on ${hosts.length === 1 ? hosts[0]?.name : `${hosts.length} machines`}`,
      ...(r.limits ?? []).map(l => `${providerName(l.provider)} ${windowName(l.window)} ${pct(l.usedPercent)}`),
      r.spend && money(r.spend),
    ].filter(Boolean)

    return (
      <Box flexDirection="column">
        <Box>
          <Text dimColor>Mac </Text>
          <Text wrap="truncate-end">{mac.join(' · ')}</Text>
          {r.isThrottling && <Text color="warning"> · throttling</Text>}
          {(r.pressure === 'warning' || r.pressure === 'critical') && <Text color="warning"> · short of memory</Text>}
        </Box>
        {(agents.length > 0 || waiting > 0) && (
          <Box>
            <Text dimColor>Agents </Text>
            <Text wrap="truncate-end">{agents.join(' · ')}</Text>
            {waiting > 0 && <Text color="warning"> · {waiting} waiting on you</Text>}
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const r = reading
    if (!r || r.isDown) {
      return <Text dimColor>Actvt isn't answering. Open it, and turn on Settings › MCP.</Text>
    }
    const title = (s?: string) => s ?? ''
    const folder = (p?: string) => (p ? p.split('/').filter(Boolean).at(-1) ?? p : '')

    return (
      <Box flexDirection="column">
        <Text bold>Running on this Mac</Text>
        {r.live === undefined && <Text dimColor>Needs a license that includes agent sessions.</Text>}
        {r.live?.length === 0 && <Text dimColor>No agents running.</Text>}
        {r.live?.map(x => (
          <Box>
            <Text>{agentName(x.agentKind)} </Text>
            <Text dimColor>{folder(x.projectPath)} </Text>
            <Text wrap="truncate-end">{title(x.title)}</Text>
          </Box>
        ))}
        {r.hosts && r.hosts.length > 0 && <Text bold>Other machines</Text>}
        {r.hosts?.map(h => (
          <Box>
            <Text>{h.name} </Text>
            {h.error ? <Text color="error" wrap="truncate-end">{h.error}</Text> : <Text>{h.sessions} running</Text>}
            {!h.error && h.waiting > 0 && <Text color="warning">, {h.waiting} waiting on you</Text>}
          </Box>
        ))}
        {r.limits && r.limits.length > 0 && <Text bold>Plan limits</Text>}
        {r.limits?.map(l => (
          <Box>
            <Text>{providerName(l.provider)} {windowName(l.window)} {pct(l.usedPercent)}</Text>
            {l.resetsAt && <Text dimColor> · resets {new Date(l.resetsAt).toLocaleString()}</Text>}
          </Box>
        ))}
        {r.spend && <Text bold>Today</Text>}
        {r.spend && (
          <Box>
            <Text>{money(r.spend)}</Text>
            {r.spend.waitSeconds !== undefined && r.spend.waitSeconds >= 60 && (
              <Text dimColor> · agents waited on you {minutes(r.spend.waitSeconds)}</Text>
            )}
          </Box>
        )}
      </Box>
    )
  })
}
