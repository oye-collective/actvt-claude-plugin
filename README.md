# Actvt plugin for Claude Code

Connects Claude Code to [Actvt](https://actvt.io), a macOS menu bar app that monitors your Mac
and your AI coding agents. With this enabled, Claude can ask Actvt what is actually happening on
the machine it is running on. Ask Claude "why is my Mac slow?" and it sees which agent, process or
throttle is behind it.

## Requirements

macOS, with [Actvt](https://actvt.io) installed and its MCP server turned on in
**Settings > MCP**. This plugin is only a connector and ships no server of its own.

## Install

```sh
claude plugin marketplace add oye-collective/actvt-claude-plugin
claude plugin install actvt@actvt
```

> Already using Actvt? You may not need this. Actvt can register itself with your installed
> Claude Code and Codex CLIs from **Settings > MCP > Connected clients**, which is more reliable
> because it writes the live URL and token directly. This plugin is for people who prefer
> installing from the marketplace.

## Tools

27 tools in four groups. A client sees only the ones its license allows, because Actvt announces
only the tools it will answer.

- **System** reads live CPU, GPU, memory, network, thermal pressure and uptime, plus persisted
  history going back up to 30 days.
- **Ports** lists listening processes and can free a port. `port_kill` is annotated destructive
  so clients ask before running it, and it refuses protected, system and AI-agent processes.
- **For the agent itself.** `agent_usage_limits` returns each provider's 5-hour and weekly
  windows, when they reset, per-model caps and credits, so an agent can check before a long run
  and wait instead of dying mid-task. `agent_notify` lets it ping you when it stops and needs
  you. `session_machine_context` tells it whether a stall was the agent or the Mac.
- **Agent sessions** covers spend and token roll-ups, per-project breakdowns, transcript search,
  error patterns, remote sessions over SSH, and resume cues. `agent_sessions_query` with
  `onlyLive` lists the Claude Code, Codex and pi sessions running on this Mac right now, each
  with its folder, so an agent can see whether another agent is already working in this repo.

The free tier gets the system and port tools and `agent_notify`, 13 in all. A Basic license adds
the session tools over the last 30 days, and remote sessions. A trial or Premium adds full
history and `agent_usage_limits`. The full transcript tool also needs **Settings > MCP** to allow
raw transcripts.

## The band above the prompt

In a current Claude Code the plugin also draws two lines above your prompt, read from Actvt every
30 seconds, and plan limits every 5 minutes, the rate Actvt itself checks them. If they don't show, `claude update` brings the version that draws them.

```
Mac     CPU 32% · GPU 22% · memory normal
Agents  2 Claude Code, 1 Codex running · 3 on dgx · Claude 5h 41% · Claude week 78% · $4.20 today · 1 waiting on you
```

The first line is this Mac's load, and it says so when macOS throttles or runs short of memory.
The second is the agents running here and on your Remote Sessions machines, how many of those wait
on your answer, your plan limits and what today has cost so far. Each part shows only what your
license already gets over MCP, as Tools above lists it. Type `/actvt`
for the same data per session and per machine, with when each limit resets. Esc closes it.

The band asks only Actvt, on this Mac, and makes no other network call. With Actvt closed or its
MCP server off it shows one line saying so. Outside macOS it draws nothing. Collapse it with the
`[-]` at its right edge.

## How the token works

Actvt binds loopback at `http://127.0.0.1:4096/mcp` behind a bearer token that is generated per
install and kept in the Keychain. While the server runs it mirrors the token to an owner-only
file at `~/Library/Application Support/ACTVT/mcp/endpoint.json`, and `scripts/actvt-auth.sh`
reads it at connection time. No token is stored in this repository.

Actvt serves only on 4096. If another app holds that port, Actvt waits and binds as soon as it is
free, and Settings > MCP shows the server as stopped meanwhile. Versions before 1.3.0 moved to a
random port instead, and for those you set `ACTVT_MCP_URL` to the URL in `endpoint.json` before
starting Claude Code. Run `scripts/actvt-auth.sh` directly to diagnose a failed connection; it prints the
reason.

## License

This plugin, meaning the manifest, MCP config, helper script and band here, is MIT licensed. **The
Actvt application itself is closed source** and is distributed from [actvt.io](https://actvt.io).
