import { expect, test } from 'claude-code/testing'

import { decode, money, toReading } from './reading'

const BAND = {
  plugin: 'actvt',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 200, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

// Replies as Actvt sends them: arrays of objects as {fields, rows}.
const REPLIES: Record<string, unknown> = {
  system_metrics_snapshot: {
    cpu: { usage: { idle: 68, system: 4, user: 28 } },
    gpu: { usage: { active: 22.4 } },
    memory: { pressure: 'normal' },
  },
  system_thermal_current: { level: 0, name: 'nominal', isThrottling: false },
  agent_sessions_query: {
    items: { fields: ['agentKind', 'projectPath', 'title'], rows: [['claudeCode', '/p/a', 'A'], ['claudeCode', '/p/b', 'B'], ['codexCLI', '/p/c', 'C']] },
    liveness: { enabled: true },
  },
  agent_remote_sessions: {
    items: {
      fields: ['error', 'host', 'hostname', 'sessions'],
      rows: [['', 'dgx', 'dgx', { fields: ['activity'], rows: [['working'], ['needsUser'], [null]] }]],
    },
  },
  agent_usage_limits: {
    items: {
      fields: ['provider', 'session', 'state', 'weekly'],
      rows: [
        ['claudeCode', { name: 'session', usedPercent: 41 }, 'ok', { name: 'weekly', usedPercent: 78 }],
        ['codexCLI', { name: 'monthly', usedPercent: 2 }, 'ok', null],
      ],
    },
  },
  agent_recent_activity: { fields: ['costUSD', 'unpricedSessionCount', 'waitSeconds'], rows: [[4.2, 0, 720]] },
}

type Answer = {
  tools?: Record<string, unknown>
  isConnected?: boolean
  platform?: string
  onConnect?: () => void
  onCall?: (tool: string) => void
}

function engine(on: any, { tools = REPLIES, isConnected = true, platform = 'macos', onConnect, onCall }: Answer = {}) {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'actvt' } }))
  on('session.info', () => ({ value: { platform } }))
  on('clock.every', () => ({ value: undefined }))
  on('mcp.connect', () => (onConnect?.(), {
    value: isConnected ? { isConnected: true, server: 'actvt' } : { isConnected: false, reason: 'failed', message: 'down' },
  }))
  on('mcp.call', (_: unknown, e: any) => (onCall?.(e.tool),
    e.tool in tools
      ? { value: { content: [{ type: 'text', text: JSON.stringify(tools[e.tool]) }], isError: false } }
      : { value: { content: [{ type: 'text', text: 'unknown tool' }], isError: true } }),
  )
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
}

// session.start doesn't wait for Actvt; /actvt does, so a test reads through it.
const openPane = ($: any) => $.command.run({ command: 'actvt', args: '' })
const start = async ($: any) => {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await openPane($)
}

test('the band shows the Mac, the agents, limits and spend', async ($, on) => {
  engine(on)
  await start($)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /^CPU/ }))?.text).toBe('CPU 32% · GPU 22% · memory normal')
    expect((await ui.find({ type: 'Text', text: /running/ }))?.text).toBe(
      '2 Claude Code, 1 Codex running · 2 on dgx · Claude 5h 41% · Claude week 78% · Codex month 2% · $4.20 today',
    )
    expect((await ui.find({ type: 'Text', text: /waiting/ }))?.text).toBe(' · 1 waiting on you')
    await ui.unmount()
  }
})

test('plan limits are read once per 5 minutes, and stay in the band between reads', async ($, on) => {
  let limitReads = 0
  engine(on, { onCall: tool => tool === 'agent_usage_limits' && limitReads++ })
  await start($)
  await openPane($)
  expect(limitReads).toBe(1)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /running/ }))?.text).toMatch(/Claude 5h 41% · Claude week 78% · Codex month 2%/)
  await ui.unmount()
})

test('a free license shows only what Actvt answers', async ($, on) => {
  engine(on, { tools: { system_metrics_snapshot: REPLIES.system_metrics_snapshot } })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^CPU/ }))?.text).toBe('CPU 32% · GPU 22% · memory normal')
  expect(await ui.find({ type: 'Text', text: /Agents/ })).toBeUndefined()
  await ui.unmount()
})

test('with Actvt closed the band is one quiet line', async ($, on) => {
  engine(on, { isConnected: false })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /isn't answering/ }))?.text).toMatch(/^Actvt isn't answering/)
  await ui.unmount()
})

test('off macOS the mod draws nothing and calls nothing', async ($, on) => {
  let calls = 0
  engine(on, { platform: 'linux', onConnect: () => calls++ })
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  expect(calls).toBe(0)
  await ui.unmount()
})

test('decoding and spend wording', () => {
  expect(decode({ fields: ['a', 'b'], rows: [[1, { fields: ['c'], rows: [[2]] }]] })).toEqual([{ a: 1, b: [{ c: 2 }] }])
  expect(money({ costUSD: 0, unpriced: 2 })).toBe('cost unknown today')
  expect(money({ costUSD: 3, unpriced: 1 })).toBe('$3.00 today (1 unpriced)')
  expect(toReading({}).isDown).toBe(true)
})
