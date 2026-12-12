# AI Team Studio

A desktop app for Claude Code users. It shows how Claude works, live: every prompt, reply, reasoning step, tool call and subagent, laid out on one timeline. It also lets you edit an MCP server of extra AI models (the `ai-team` server) and set up Claude Code subagents.

![logo](assets/icon.png)

## What's inside

- **Activity:** every Claude Code session on your PC (from `~/.claude/projects`), newest first.
  - Sessions active in the last 2 minutes update live.
  - Conversations that Claude compacted or continued appear as one entry with numbered parts.
  - A swimlane timeline gives each agent a row and colours every tool call by type. An agent tree shows who started whom. A step-by-step history lists each turn, reply and tool call, with its input and result.
- **Tools:** edit the tools of your `ai-team` MCP server: models, backup models, prompts, inputs, plus add, duplicate or turn off tools. Try a tool against the real server, or see exactly what Claude receives.
- **Providers & keys:** any OpenAI-compatible API. Keys are written to the server's `.env` and only ever shown masked.
- **Call log:** every request the server sends to a provider, with its result and timing.
- **Subagent guide:** six short steps on Claude Code subagents, with a creator that writes the agent file for you.
- **About:** version, links, changelog and updates.

## Install

You need [Node.js](https://nodejs.org) 20 or newer and [Git](https://git-scm.com).

```
git clone https://github.com/jjtjtyt6644/ai-team-studio.git
cd ai-team-studio
npm install
npm start
```

If npm blocked Electron's download script, also run `node node_modules/electron/install.js`. On Windows you can then double-click `Start AI Team Studio.cmd`.

## Updates

The app checks GitHub Releases when it starts and every six hours. When a newer version exists, a bar offers **Update and restart**. For a git clone, that:

1. Checks the copy has no local edits and pulls from this repository.
2. Fast-forwards to the release tag.
3. Runs `npm install` if the packages changed.
4. Restarts the app.

## The ai-team server

The Tools, Providers and Call log screens need an `ai-team` MCP server that keeps its tools in `tools.json` and logs calls to `logs/calls.jsonl`. The app finds it through Claude Code's registration in `~/.claude.json` (`mcpServers.ai-team`). The Activity view and the subagent guide work without it.

## Limits

Claude's reasoning text is stored encrypted in transcripts. The app shows *where* each reasoning step happened, not what it said. Some older subagents have no transcript of their own. For those, the app shows the call and its result only.

See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.
