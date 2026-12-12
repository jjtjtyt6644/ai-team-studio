// Parses Claude Code session transcripts (~/.claude/projects/<project>/<session>.jsonl)
// and their subagent transcripts (<session>/subagents/agent-<id>.jsonl + .meta.json)
// into a tree of agents with timeline events. Files are read incrementally so a
// live session can be followed cheaply.
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROJECTS = path.join(os.homedir(), '.claude', 'projects');
const MAX_TEXT = 20_000; // cap on stored tool results / texts per event

const clip = (s, n = MAX_TEXT) => (typeof s === 'string' && s.length > n ? s.slice(0, n) + `\n… [${s.length - n} more chars]` : s);

function categorize(name) {
  if (name === 'Agent' || name === 'Task') return { category: 'agent' };
  const m = name.match(/^mcp__(.+?)__(.+)$/);
  if (m) return { category: 'mcp', server: m[1], tool: m[2] };
  return { category: 'builtin' };
}

/** One-line summary of a tool call's input. */
function summarize(name, input = {}) {
  const pick = input.description ?? input.query ?? input.command ?? input.file_path ?? input.pattern ??
    input.url ?? input.prompt ?? input.path ?? input.skill ?? input.intro ?? input.title;
  if (typeof pick === 'string') return pick.replace(/\s+/g, ' ').slice(0, 160);
  const s = JSON.stringify(input);
  return s.length > 160 ? s.slice(0, 157) + '…' : s;
}

function resultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c) => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : `[${c.type}]`)).join('\n');
  }
  return content == null ? '' : JSON.stringify(content);
}

/** Split a user message into what the person typed vs. injected context blocks. */
function splitUserText(text) {
  const blocks = [];
  const visible = text.replace(/<(system-reminder|local-command-[a-z]+|command-[a-z-]+|task-notification|side-sessions-event|pasted_content[^>]*)>[\s\S]*?<\/\1[^>]*>/g, (m, tag) => {
    blocks.push(tag.split(' ')[0]);
    return '';
  }).trim();
  return { visible, contextBlocks: blocks };
}

class AgentLog {
  constructor(file, info = {}) {
    this.file = file;
    this.offset = 0;
    this.partial = '';
    this.id = info.id ?? 'main';
    this.agentType = info.agentType ?? 'main';
    this.description = info.description ?? '';
    this.model = info.model ?? '';
    this.parentToolUseId = info.toolUseId ?? null;
    this.title = '';
    this.events = [];
    this.tools = new Map(); // tool_use id -> event
    this.firstTs = null;
    this.lastTs = null;
    this.version = 0;
  }

  /** Read any bytes appended since last time. Returns true if something changed. */
  refresh() {
    let size;
    try { size = fs.statSync(this.file).size; } catch { return false; }
    if (size < this.offset) { // file was rewritten: start over
      Object.assign(this, { offset: 0, partial: '', events: [], tools: new Map() });
    }
    if (size === this.offset) return false;
    const fd = fs.openSync(this.file, 'r');
    try {
      const buf = Buffer.alloc(size - this.offset);
      fs.readSync(fd, buf, 0, buf.length, this.offset);
      this.offset = size;
      const text = this.partial + buf.toString('utf8');
      const lines = text.split('\n');
      this.partial = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try { this.ingest(JSON.parse(line)); } catch { /* skip malformed line */ }
      }
    } finally { fs.closeSync(fd); }
    this.version++;
    return true;
  }

  touch(ts) {
    if (!ts) return;
    if (!this.firstTs || ts < this.firstTs) this.firstTs = ts;
    if (!this.lastTs || ts > this.lastTs) this.lastTs = ts;
  }

  ingest(rec) {
    const ts = rec.timestamp;
    switch (rec.type) {
      case 'custom-title': this.title = rec.customTitle; return;
      case 'assistant': return this.ingestAssistant(rec, ts);
      case 'user': return this.ingestUser(rec, ts);
      case 'system':
        if (rec.subtype === 'compact_boundary') this.events.push({ kind: 'note', ts, text: 'Context compacted (earlier conversation summarized)' });
        return;
      default: return;
    }
  }

  ingestAssistant(rec, ts) {
    this.touch(ts);
    const msg = rec.message ?? {};
    if (msg.model && !this.model) this.model = msg.model;
    for (const c of msg.content ?? []) {
      if (c.type === 'thinking' || c.type === 'redacted_thinking') {
        const text = c.thinking ?? '';
        this.events.push({ kind: 'thinking', ts, text: clip(text), hidden: !text });
      } else if (c.type === 'text' && c.text?.trim()) {
        this.events.push({ kind: 'text', ts, text: clip(c.text) });
      } else if (c.type === 'tool_use') {
        const ev = {
          kind: 'tool', ts, id: c.id, name: c.name, input: c.input, summary: summarize(c.name, c.input),
          ...categorize(c.name), status: 'running', result: null, endTs: null, meta: null,
        };
        this.tools.set(c.id, ev);
        this.events.push(ev);
      }
    }
  }

  ingestUser(rec, ts) {
    this.touch(ts);
    const content = rec.message?.content;
    if (Array.isArray(content) && content.some((c) => c.type === 'tool_result')) {
      for (const c of content) {
        if (c.type !== 'tool_result') continue;
        const ev = this.tools.get(c.tool_use_id);
        if (!ev) continue;
        ev.status = c.is_error ? 'error' : 'done';
        ev.result = clip(resultText(c.content));
        ev.endTs = ts;
        const r = rec.toolUseResult;
        if (r && typeof r === 'object' && !Array.isArray(r)) {
          ev.meta = {
            agentId: r.agentId, agentType: r.agentType, model: r.resolvedModel,
            totalTokens: r.totalTokens, totalDurationMs: r.totalDurationMs, toolUseCount: r.totalToolUseCount,
          };
        }
      }
      return;
    }
    if (rec.isMeta) return;
    const raw = typeof content === 'string' ? content
      : Array.isArray(content) ? content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : '';
    const { visible, contextBlocks } = splitUserText(raw);
    if (!visible && !contextBlocks.length) return;
    this.events.push({ kind: 'user', ts, text: clip(visible), contextBlocks, isSidechain: !!rec.isSidechain });
  }

  stats() {
    const s = { tools: 0, mcp: 0, agents: 0, errors: 0, thinking: 0, running: 0, byServer: {} };
    for (const e of this.events) {
      if (e.kind === 'thinking') s.thinking++;
      if (e.kind !== 'tool') continue;
      s.tools++;
      if (e.category === 'mcp') { s.mcp++; s.byServer[e.server] = (s.byServer[e.server] ?? 0) + 1; }
      if (e.category === 'agent') s.agents++;
      if (e.status === 'error') s.errors++;
      if (e.status === 'running') s.running++;
    }
    return s;
  }

  snapshot() {
    return {
      id: this.id, agentType: this.agentType, description: this.description, model: this.model,
      parentToolUseId: this.parentToolUseId, title: this.title, firstTs: this.firstTs, lastTs: this.lastTs,
      events: this.events, stats: this.stats(),
    };
  }
}

/** A session: main transcript plus every subagent transcript next to it. */
class SessionLog {
  constructor(file) {
    this.file = file;
    this.sessionId = path.basename(file, '.jsonl');
    this.subDir = path.join(path.dirname(file), this.sessionId, 'subagents');
    this.main = new AgentLog(file);
    this.subs = new Map();
  }

  refresh() {
    let changed = this.main.refresh();
    let entries = [];
    try { entries = fs.readdirSync(this.subDir); } catch { /* no subagents yet */ }
    for (const name of entries) {
      const m = name.match(/^agent-(.+)\.jsonl$/);
      if (!m) continue;
      let log = this.subs.get(m[1]);
      if (!log) {
        let meta = {};
        try { meta = JSON.parse(fs.readFileSync(path.join(this.subDir, `agent-${m[1]}.meta.json`), 'utf8')); } catch { /* meta optional */ }
        log = new AgentLog(path.join(this.subDir, name), { id: m[1], ...meta });
        this.subs.set(m[1], log);
        changed = true;
      }
      changed = log.refresh() || changed;
    }
    return changed;
  }

  snapshot() {
    const agents = [this.main, ...this.subs.values()].map((a) => a.snapshot());
    // Attach each subagent to the agent whose tool call spawned it.
    const owner = new Map();
    for (const a of agents) for (const e of a.events) if (e.kind === 'tool' && e.category === 'agent') owner.set(e.id, a.id);
    for (const a of agents) {
      if (a.id === 'main') { a.parentId = null; continue; }
      a.parentId = owner.get(a.parentToolUseId) ?? 'main';
    }
    // Let each Agent tool call know which subagent transcript it produced.
    const byToolUse = new Map(agents.filter((a) => a.parentToolUseId).map((a) => [a.parentToolUseId, a.id]));
    for (const a of agents) for (const e of a.events) if (e.kind === 'tool' && e.category === 'agent') e.childAgentId = byToolUse.get(e.id) ?? e.meta?.agentId ?? null;
    return { sessionId: this.sessionId, file: this.file, title: this.main.title, agents };
  }
}

// ---- session list -----------------------------------------------------------

function readSlice(file, start, length) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, start);
    return buf.subarray(0, n).toString('utf8');
  } finally { fs.closeSync(fd); }
}

function quickInfo(file, size) {
  const info = { title: '', cwd: '', lastPrompt: '' };
  try {
    const head = readSlice(file, 0, Math.min(size, 64 * 1024));
    const cwd = head.match(/"cwd":"((?:[^"\\]|\\.)*)"/);
    if (cwd) info.cwd = JSON.parse(`"${cwd[1]}"`);
    const tailStart = Math.max(0, size - 256 * 1024);
    const lines = readSlice(file, tailStart, size - tailStart).split('\n');
    for (let i = lines.length - 1; i >= 0 && (!info.title || !info.lastPrompt); i--) {
      const l = lines[i];
      if (!info.title && l.includes('"custom-title"')) { try { info.title = JSON.parse(l).customTitle; } catch {} }
      if (!info.lastPrompt && l.includes('"last-prompt"')) { try { info.lastPrompt = JSON.parse(l).lastPrompt; } catch {} }
    }
  } catch { /* unreadable: leave blank */ }
  return info;
}

/** Most recent sessions across all projects. */
function listSessions(limit = 150) {
  const out = [];
  let projects = [];
  try { projects = fs.readdirSync(PROJECTS, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return out; }
  for (const p of projects) {
    const dir = path.join(PROJECTS, p.name);
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const file = path.join(dir, f);
      try {
        const st = fs.statSync(file);
        out.push({ file, sessionId: f.slice(0, -6), project: p.name, mtime: st.mtimeMs, size: st.size,
          hasSubagents: fs.existsSync(path.join(dir, f.slice(0, -6), 'subagents')) });
      } catch { /* vanished */ }
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out.slice(0, limit).map((s) => ({ ...s, ...quickInfo(s.file, s.size) }));
}

module.exports = { SessionLog, listSessions, PROJECTS };
