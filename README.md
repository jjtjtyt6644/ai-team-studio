# AI Team Studio

Desktop app (Electron) for your `ai-team` MCP server and for watching how Claude Code works.

Start it by double-clicking `Start AI Team Studio.cmd`, or run `npm start`.

After a fresh clone, run `npm install`. If npm blocked Electron's download script, also run `node node_modules/electron/install.js`.

The app expects the `ai-team` MCP server's config-driven version, which loads its tools from `tools.json` and logs calls to `logs/calls.jsonl`.

## Views

- **Activity**: every Claude Code session from `~/.claude/projects`, newest first. Sessions active in the last 2 minutes show a green dot and update live.
  - The swimlane chart has one row per agent (the main agent plus each subagent) and colors every tool call: pink for ai-team, green for other MCP servers, orange for subagent launches, grey for built-in tools and purple for reasoning. Idle gaps are collapsed into dashed lines.
  - The agent tree shows which agent started which.
  - The timeline shows the selected agent's prompts, replies, reasoning steps and tool calls. Click a call to see its full input and result.
- **Tools**: edit, add, duplicate, disable or delete ai-team tools. You can change the model, fallbacks, system prompt, the description Claude sees and which inputs the tool accepts. **Test run** calls the real server over MCP. **What Claude sees** shows the live tool definition.
- **Providers & keys**: any OpenAI-compatible API. Keys are written to the server's `.env` file and are only ever shown masked.
- **Call log**: every provider call the server makes (`logs/calls.jsonl`), with the model, fallbacks, errors and timing.

## How it connects

- The server's location is read from Claude Code's registration in `~/.claude.json` (`mcpServers.ai-team`).
- Tools live in `tools.json` next to `ai_team_mcp.py`. Saving keeps the previous version as `tools.json.bak`.
- Changes reach Claude in **new sessions**, or after reconnecting `ai-team` from the MCP menu.

## Limits

Claude's reasoning text is stored encrypted in transcripts. The app shows *where* each reasoning step happened, but not its content. Some older subagents have no saved transcript of their own. For those, the app shows the call and its result only.
