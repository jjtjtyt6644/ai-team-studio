// Talks to the real ai-team server over MCP stdio, exactly as Claude Code does.
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

async function withServer(server, fn) {
  const transport = new StdioClientTransport({
    command: server.python,
    args: [server.script],
    cwd: server.dir,
    env: { ...process.env, ...server.env, PYTHONIOENCODING: 'utf-8' },
    stderr: 'pipe',
  });
  const stderr = [];
  transport.stderr?.on('data', (d) => stderr.push(d.toString()));
  const client = new Client({ name: 'ai-team-studio', version: '1.0.0' });
  try {
    await client.connect(transport);
    return await fn(client, stderr);
  } finally {
    await client.close().catch(() => {});
  }
}

/** List tools as the server exposes them (name, description, input schema). */
async function listTools(server) {
  return withServer(server, async (client) => (await client.listTools()).tools);
}

/** Call one tool and return its text, timing and the server's stderr log. */
async function callTool(server, name, args) {
  const started = Date.now();
  try {
    return await withServer(server, async (client, stderr) => {
      const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 });
      const text = (res.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      return { ok: !res.isError, text, durationMs: Date.now() - started, log: stderr.join('') };
    });
  } catch (err) {
    return { ok: false, text: String(err?.message ?? err), durationMs: Date.now() - started, log: '' };
  }
}

module.exports = { listTools, callTool };
