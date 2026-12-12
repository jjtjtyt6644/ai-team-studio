/* AI Team Studio renderer. Talks to the main process only through window.studio. */
const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const SVGNS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v);
  }
  for (const kid of kids) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}

const fmtTime = (ts) => (ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
function fmtDur(ms) {
  if (ms == null || isNaN(ms)) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}
function fmtAgo(ms) {
  const d = Date.now() - ms;
  if (d < 60_000) return 'just now';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  return new Date(ms).toLocaleDateString();
}
function toast(msg, isErr = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (isErr ? ' err' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), 3500);
}

const S = {
  server: null, config: null, saved: '', keys: {}, selTool: 0, testResult: null, testing: false, liveSchema: null,
  sessions: [], session: null, file: null, selAgent: 'main', expanded: new Set(),
  filters: { user: true, text: true, thinking: true, tool: true }, view: 'activity',
};

// ---- tabs -------------------------------------------------------------------
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (!b) return;
  S.view = b.dataset.view;
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${S.view}`));
  if (S.view === 'calls') renderCalls();
});

// =============================================================================
// Activity
// =============================================================================
const isLive = (s) => Date.now() - s.mtime < 120_000;

async function loadSessions() {
  S.sessions = await studio.listSessions();
  renderSessionList();
}

function renderSessionList() {
  const q = $('#sessionSearch').value.toLowerCase();
  const list = $('#sessionList');
  list.replaceChildren(...S.sessions
    .filter((x) => !q || `${x.title} ${x.lastPrompt} ${x.cwd}`.toLowerCase().includes(q))
    .map((x) => h('div', { class: 'session-item' + (x.file === S.file ? ' selected' : ''), onclick: () => openSession(x.file) },
      h('div', { class: 't' }, isLive(x) ? [h('span', { class: 'live-dot' }), ' '] : null, x.title || x.lastPrompt || x.sessionId),
      h('div', { class: 'm' }, h('span', {}, fmtAgo(x.mtime)), h('span', {}, `${Math.round(x.size / 1024)} KB`),
        x.hasSubagents ? h('span', {}, 'subagents') : null, h('span', { title: x.cwd }, (x.cwd || '').split(/[\\/]/).pop())))));
}

async function openSession(file) {
  S.file = file;
  S.selAgent = 'main';
  S.expanded.clear();
  S.session = await studio.openSession(file);
  renderSessionList();
  renderSession(false);
}

studio.onSessionUpdate((snap) => {
  if (snap.file !== S.file) return;
  S.session = snap;
  renderSession(true);
  const item = S.sessions.find((x) => x.file === snap.file);
  if (item) item.mtime = Date.now();
});

const agentById = (id) => S.session?.agents.find((a) => a.id === id);
const agentName = (a) => (a.id === 'main' ? 'Main agent' : a.description || a.agentType || a.id);
const isAiTeam = (ev) => ev.category === 'mcp' && ev.server === (S.server?.name ?? 'ai-team');
const evClass = (ev) => (ev.kind !== 'tool' ? ev.kind : isAiTeam(ev) ? 'ai-team' : ev.category);
const COLORS = { builtin: '#8b94a5', mcp: '#3ecf8e', 'ai-team': '#ff7ab6', agent: '#ffb347', thinking: '#b48cff' };

/** Agents in tree order with depth. */
function orderedAgents() {
  const agents = S.session?.agents ?? [];
  const kids = new Map();
  for (const a of agents) if (a.parentId != null) kids.set(a.parentId, [...(kids.get(a.parentId) ?? []), a]);
  const out = [];
  const walk = (a, depth) => {
    out.push({ a, depth });
    for (const k of (kids.get(a.id) ?? []).sort((x, y) => (x.firstTs ?? '').localeCompare(y.firstTs ?? ''))) walk(k, depth + 1);
  };
  const main = agents.find((a) => a.id === 'main');
  if (main) walk(main, 0);
  for (const a of agents) if (!out.some((o) => o.a === a)) out.push({ a, depth: 1 });
  return out;
}

function renderSession(isUpdate) {
  const snap = S.session;
  const root = $('#sessionMain');
  if (!snap) return;
  const prevTl = $('.timeline', root);
  const prevScroll = prevTl ? { top: prevTl.scrollTop, atBottom: prevTl.scrollHeight - prevTl.scrollTop - prevTl.clientHeight < 60 } : null;

  const all = snap.agents;
  const tot = all.reduce((t, a) => {
    t.tools += a.stats.tools; t.thinking += a.stats.thinking; t.errors += a.stats.errors; t.running += a.stats.running;
    for (const [k, v] of Object.entries(a.stats.byServer)) t.byServer[k] = (t.byServer[k] ?? 0) + v;
    return t;
  }, { tools: 0, thinking: 0, errors: 0, running: 0, byServer: {} });
  const live = tot.running > 0 || Date.now() - new Date(all[0]?.lastTs ?? 0).getTime() < 120_000;
  const aiCalls = tot.byServer[S.server?.name ?? 'ai-team'] ?? 0;

  const head = h('div', { class: 's-head' },
    h('h2', {}, live ? h('span', { class: 'live-dot', title: 'Live' }) : null, snap.title || 'Untitled session'),
    h('div', { class: 'chips' },
      h('span', { class: 'chip' }, h('b', {}, all.length - 1), ' subagents'),
      h('span', { class: 'chip' }, h('b', {}, tot.tools), ' tool calls'),
      h('span', { class: 'chip' }, h('b', {}, aiCalls), ` ${S.server?.name ?? 'ai-team'} calls`),
      ...Object.entries(tot.byServer).filter(([k]) => k !== (S.server?.name ?? 'ai-team')).map(([k, v]) => h('span', { class: 'chip' }, h('b', {}, v), ` ${k}`)),
      h('span', { class: 'chip' }, h('b', {}, tot.thinking), ' reasoning steps'),
      tot.errors ? h('span', { class: 'chip' }, h('b', {}, tot.errors), ' errors') : null,
      tot.running ? h('span', { class: 'chip' }, h('b', {}, tot.running), ' running') : null),
    h('div', { class: 'sub mono' }, snap.file));

  root.replaceChildren(head, renderLanes(), h('div', { class: 's-body' }, renderTree(), renderTimeline()));

  const tl = $('.timeline', root);
  if (isUpdate && prevScroll) tl.scrollTop = prevScroll.atBottom ? tl.scrollHeight : prevScroll.top;
  else tl.scrollTop = tl.scrollHeight;
}

function renderLanes() {
  const rows = orderedAgents();
  const wrap = h('div', { class: 'lanes' });
  const width = Math.max(600, ($('#sessionMain').clientWidth || 1000) - 34);
  const labelW = 190, rowH = 22, H = rows.length * rowH + 18;
  const times = [];
  for (const { a } of rows) for (const e of a.events) { if (e.ts) times.push(+new Date(e.ts)); if (e.endTs) times.push(+new Date(e.endTs)); }
  if (!times.length) return wrap;
  const anyRunning = rows.some(({ a }) => a.stats.running);
  if (anyRunning) times.push(Date.now());
  times.sort((a, b) => a - b);
  const t0 = times[0], t1 = times[times.length - 1];
  const span = Math.max(1, t1 - t0);
  // Collapse idle gaps (> 60s with no activity) to 10s so busy stretches stay readable.
  const GAP = 60_000, KEEP = 10_000;
  const gaps = [];
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > GAP) gaps.push({ a: times[i - 1], b: times[i] });
  const virt = (t) => {
    let v = t - t0;
    for (const g of gaps) {
      if (t >= g.b) v -= g.b - g.a - KEEP;
      else if (t > g.a) v -= (t - g.a) * (1 - KEEP / (g.b - g.a));
    }
    return v;
  };
  const vspan = Math.max(1, virt(t1));
  const x = (t) => labelW + (virt(t) / vspan) * (width - labelW - 8);

  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, height: H });
  for (const g of gaps) {
    const gx = (x(g.a) + x(g.b)) / 2;
    const line = s('line', { x1: gx, x2: gx, y1: 0, y2: H - 14, stroke: '#5b6475', 'stroke-dasharray': '3 3' });
    line.append(s('title', {}, `idle ${fmtDur(g.b - g.a)}`));
    svg.append(line);
  }
  rows.forEach(({ a, depth }, i) => {
    const y = i * rowH;
    const sel = a.id === S.selAgent;
    const pick = () => { S.selAgent = a.id; renderSession(false); };
    svg.append(s('rect', { class: 'lane-bg' + (sel ? ' sel' : ''), x: 0, y: y + 1, width, height: rowH - 2, rx: 4, onclick: pick }));
    const label = `${'  '.repeat(depth)}${depth ? '└ ' : ''}${agentName(a)}`;
    svg.append(s('text', { class: 'lane-label' + (sel ? ' sel' : ''), x: 6, y: y + 15, onclick: pick }, label.length > 30 ? label.slice(0, 29) + '…' : label));
    for (const e of a.events) {
      if (!e.ts) continue;
      const start = +new Date(e.ts);
      if (e.kind === 'thinking') {
        svg.append(s('rect', { x: x(start), y: y + 5, width: 2, height: rowH - 10, fill: COLORS.thinking, opacity: 0.7 }));
      } else if (e.kind === 'tool') {
        const end = e.endTs ? +new Date(e.endTs) : (e.status === 'running' ? Date.now() : start);
        const r = s('rect', { x: x(start), y: y + 4, width: Math.max(3, x(end) - x(start)), height: rowH - 8, rx: 2, fill: COLORS[evClass(e)], opacity: e.status === 'error' ? 0.45 : 0.9, onclick: pick });
        r.append(s('title', {}, `${e.name}\n${e.summary}\n${fmtDur(end - start)}${e.status === 'error' ? ' (error)' : ''}`));
        svg.append(r);
      }
    }
  });
  svg.append(s('text', { x: labelW, y: H - 3, fill: '#5b6475', 'font-size': 10 }, fmtTime(t0)));
  svg.append(s('text', { x: width - 8, y: H - 3, fill: '#5b6475', 'font-size': 10, 'text-anchor': 'end' }, `${fmtTime(t1)} · ${fmtDur(span)} total`));
  wrap.append(h('div', { class: 'legend' },
    h('span', {}, h('i', { style: `background:${COLORS['ai-team']}` }), `${S.server?.name ?? 'ai-team'} (your AI tools)`),
    h('span', {}, h('i', { style: `background:${COLORS.mcp}` }), 'other MCP'),
    h('span', {}, h('i', { style: `background:${COLORS.agent}` }), 'subagent launch'),
    h('span', {}, h('i', { style: `background:${COLORS.builtin}` }), 'built-in tool'),
    h('span', {}, h('i', { style: `background:${COLORS.thinking}` }), 'reasoning')), svg);
  return wrap;
}

function renderTree() {
  const tree = h('div', { class: 'tree' });
  for (const { a, depth } of orderedAgents()) {
    const ai = a.stats.byServer[S.server?.name ?? 'ai-team'] ?? 0;
    tree.append(h('div', {
      class: 'tree-node' + (a.id === S.selAgent ? ' selected' : ''), style: `padding-left:${12 + depth * 16}px`,
      onclick: () => { S.selAgent = a.id; renderSession(false); },
    },
      h('div', { class: 'n' }, depth ? '↳ ' : '◆ ', agentName(a)),
      h('div', { class: 'd' }, a.id === 'main' ? a.model : `${a.agentType} · ${a.model || ''}`),
      h('div', { class: 'c' }, `${a.stats.tools} tools · ${a.stats.thinking} reasoning `,
        a.stats.agents ? h('span', { class: 'badge agent' }, `${a.stats.agents} agents`) : null, ' ',
        ai ? h('span', { class: 'badge ai-team' }, `${ai} ai-team`) : null, ' ',
        a.stats.errors ? h('span', { class: 'badge err' }, `${a.stats.errors} err`) : null, ' ',
        a.stats.running ? h('span', { class: 'badge run' }, 'running') : null)));
  }
  return tree;
}

function renderTimeline() {
  const a = agentById(S.selAgent) ?? agentById('main');
  const tl = h('div', { class: 'timeline' });
  if (!a) return tl;
  const f = S.filters;
  const filterBtn = (key, label) => h('button', { class: f[key] ? 'on' : '', onclick: () => { f[key] = !f[key]; renderSession(true); } }, label);
  tl.append(h('div', { class: 'tl-filter' },
    h('b', { style: 'margin-right:6px' }, agentName(a)),
    filterBtn('user', 'Prompts'), filterBtn('text', 'Replies'), filterBtn('thinking', 'Reasoning'), filterBtn('tool', 'Tool calls'),
    a.id !== 'main' && a.parentId ? h('button', { onclick: () => { S.selAgent = a.parentId; renderSession(false); } }, '↑ parent') : null));

  let firstUser = true;
  for (const ev of a.events) {
    if (ev.kind === 'note') { tl.append(evRow(ev, h('div', {}, '⚑ ', ev.text))); continue; }
    if (!f[ev.kind]) { if (ev.kind === 'user') firstUser = false; continue; }
    if (ev.kind === 'user') {
      const label = a.id !== 'main' && firstUser ? 'Task given by parent agent' : 'You';
      firstUser = false;
      if (!ev.text && ev.contextBlocks.length) {
        tl.append(evRow(ev, h('div', { class: 'ctx' }, `+ ${ev.contextBlocks.length} injected context block(s): ${[...new Set(ev.contextBlocks)].join(', ')}`)));
        continue;
      }
      tl.append(evRow(ev, h('div', { class: 'lbl' }, label), h('div', { class: 'txt' }, ev.text),
        ev.contextBlocks.length ? h('div', { class: 'ctx' }, `+ ${ev.contextBlocks.length} injected context block(s)`) : null));
    } else if (ev.kind === 'text') {
      tl.append(evRow(ev, h('div', { class: 'lbl' }, 'Claude says'), h('div', { class: 'txt' }, ev.text)));
    } else if (ev.kind === 'thinking') {
      tl.append(evRow(ev, ev.hidden
        ? h('div', {}, '◌ Reasoning step ', h('span', { class: 'hint' }, '(content is encrypted in the transcript and can’t be shown)'))
        : [h('div', {}, '◌ Reasoning'), h('div', { class: 'txt' }, ev.text)]));
    } else if (ev.kind === 'tool') {
      tl.append(evRow(ev, toolCard(a, ev)));
    }
  }
  if (!a.events.length) tl.append(h('div', { class: 'empty' }, 'No events recorded for this agent.'));
  return tl;
}

function evRow(ev, ...body) {
  return h('div', { class: `ev ${ev.kind} ${ev.kind === 'tool' ? evClass(ev) : ''}` }, h('div', { class: 'time' }, fmtTime(ev.ts)), h('div', { class: 'body' }, body));
}

function toolCard(agent, ev) {
  const key = `${agent.id}:${ev.id}`;
  const open = S.expanded.has(key);
  const dur = ev.endTs ? new Date(ev.endTs) - new Date(ev.ts) : ev.status === 'running' ? Date.now() - new Date(ev.ts) : null;
  const cls = evClass(ev);
  const badge = cls === 'agent' ? h('span', { class: 'badge agent' }, ev.input?.subagent_type ?? 'subagent')
    : cls === 'ai-team' ? h('span', { class: 'badge ai-team' }, ev.server)
    : cls === 'mcp' ? h('span', { class: 'badge mcp' }, ev.server) : null;
  const name = ev.category === 'mcp' ? ev.tool : ev.name;
  const child = ev.childAgentId && agentById(ev.childAgentId);

  const card = h('div', { class: 'card' },
    h('div', { class: 'card-h', onclick: () => { open ? S.expanded.delete(key) : S.expanded.add(key); renderSession(true); } },
      h('span', { class: `status ${ev.status}` }), badge, h('span', { class: 'name' }, name), h('span', { class: 'sum' }, ev.summary),
      h('span', { class: 'dur' }, ev.status === 'running' ? `running ${fmtDur(dur)}` : fmtDur(dur))));
  if (cls === 'agent' && (child || ev.meta)) {
    card.append(h('div', { class: 'card-b' }, h('div', { class: 'hint' },
      ev.meta?.model ? `Ran on ${ev.meta.model}` : '', ev.meta?.toolUseCount != null ? ` · ${ev.meta.toolUseCount} tool calls` : '',
      ev.meta?.totalTokens ? ` · ${ev.meta.totalTokens.toLocaleString()} tokens` : ''),
      child ? h('button', { class: 'open-agent', onclick: (e) => { e.stopPropagation(); S.selAgent = child.id; renderSession(false); } }, `Open subagent: ${agentName(child)} →`)
        : h('span', { class: 'hint' }, 'This subagent’s own transcript was not saved.')));
  }
  if (open) {
    card.append(h('div', { class: 'card-b' },
      h('div', { class: 'k' }, 'Input'), h('pre', {}, JSON.stringify(ev.input, null, 2)),
      h('div', { class: 'k' }, ev.status === 'error' ? 'Error' : 'Result'), h('pre', {}, ev.result ?? (ev.status === 'running' ? '…still running' : '(no result)'))));
  }
  return card;
}

$('#sessionSearch').addEventListener('input', renderSessionList);
$('#refreshSessions').addEventListener('click', loadSessions);
setInterval(() => { if (S.view === 'activity') loadSessions(); }, 15_000);
setInterval(() => { // keep "running" timers ticking
  if (S.view === 'activity' && S.session?.agents.some((a) => a.stats.running)) renderSession(true);
}, 2000);

// =============================================================================
// Tools + providers (shared config)
// =============================================================================
async function loadConfig() {
  const { server, config, keys } = await studio.loadTools();
  S.server = server;
  S.config = config;
  S.saved = JSON.stringify(config);
  S.keys = Object.fromEntries(keys.map((k) => [k.name, k]));
  $('#serverInfo').replaceChildren('Server: ', h('b', {}, server.dir), server.registered ? '' : ' (not registered in Claude Code)');
  markDirty();
  renderTools();
  renderProviders();
}

let validateTimer;
function markDirty() {
  const dirty = JSON.stringify(S.config) !== S.saved;
  document.body.classList.toggle('dirty', dirty);
  $('#saveBar').classList.toggle('hidden', !dirty);
  clearTimeout(validateTimer);
  if (dirty) validateTimer = setTimeout(async () => {
    const errors = await studio.validateTools(S.config);
    $('#saveErrors').textContent = errors.join('\n');
    $('#saveBtn').disabled = errors.length > 0;
  }, 250);
}

$('#saveBtn').addEventListener('click', async () => {
  const res = await studio.saveTools(S.config);
  if (!res.ok) { $('#saveErrors').textContent = res.errors.join('\n'); return toast('Not saved: fix the errors shown.', true); }
  S.saved = JSON.stringify(S.config);
  markDirty();
  renderTools();
  toast('Saved. New Claude sessions will use these tools (or reconnect ai-team via MCP).');
});
$('#discardBtn').addEventListener('click', () => {
  S.config = JSON.parse(S.saved);
  S.selTool = Math.min(S.selTool, S.config.tools.length - 1);
  markDirty(); renderTools(); renderProviders();
});

const tools = () => S.config.tools;
const savedTool = (name) => JSON.parse(S.saved).tools.find((t) => t.name === name);

function renderTools() {
  const list = $('#toolList');
  list.replaceChildren(...tools().map((t, i) => h('div', {
    class: 'tool-row' + (i === S.selTool ? ' selected' : '') + (t.enabled === false ? ' off' : ''),
    onclick: () => { S.selTool = i; S.testResult = null; S.liveSchema = null; renderTools(); },
  },
    h('div', { class: 'n' }, t.name || '(unnamed)', t.kind === 'parallel' ? h('span', { class: 'badge' }, 'parallel') : null),
    h('div', { class: 'm' }, t.kind === 'parallel' ? (t.members ?? []).join(' + ') : `${S.config.providers[t.provider]?.label ?? t.provider} · ${t.model}`))));
  renderToolEditor();
  renderToolTest();
}

function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
}
function bindInput(obj, key, opts = {}) {
  const tag = opts.multiline ? 'textarea' : 'input';
  return h(tag, {
    value: obj[key] ?? '', rows: opts.rows, placeholder: opts.placeholder ?? '', class: opts.mono ? 'mono' : '',
    oninput: (e) => { opts.onChange ? opts.onChange(e.target.value) : (obj[key] = e.target.value); markDirty(); if (opts.rerenderList) renderToolListOnly(); },
  });
}
function bindCheck(obj, key, label, hint) {
  return h('label', { class: 'check', title: hint ?? '' }, h('input', { type: 'checkbox', checked: !!obj[key], onchange: (e) => { obj[key] = e.target.checked; markDirty(); renderTools(); } }), label);
}
function renderToolListOnly() {
  const sel = S.selTool;
  document.querySelectorAll('#toolList .tool-row').forEach((row, i) => {
    const t = tools()[i];
    $('.n', row).firstChild.textContent = t.name || '(unnamed)';
    $('.m', row).textContent = t.kind === 'parallel' ? (t.members ?? []).join(' + ') : `${S.config.providers[t.provider]?.label ?? t.provider} · ${t.model}`;
    row.classList.toggle('selected', i === sel);
  });
}

function renameTool(tool, newName) {
  const old = tool.name;
  tool.name = newName;
  for (const t of tools()) if (t.kind === 'parallel') t.members = (t.members ?? []).map((m) => (m === old ? newName : m));
}

function renderToolEditor() {
  const ed = $('#toolEditor');
  const t = tools()[S.selTool];
  if (!t) { ed.replaceChildren(h('div', { class: 'empty' }, 'No tools yet. Click “+ New tool”.')); return; }
  const providers = Object.entries(S.config.providers);
  const isChat = (t.kind ?? 'chat') === 'chat';

  const kindSel = h('select', { onchange: (e) => {
    t.kind = e.target.value;
    if (t.kind === 'parallel') t.members ??= [];
    else { t.provider ??= providers[0]?.[0]; t.model ??= ''; }
    markDirty(); renderTools();
  } }, h('option', { value: 'chat' }, 'Single model'), h('option', { value: 'parallel' }, 'Parallel (ask several tools, compare)'));
  kindSel.value = t.kind ?? 'chat';

  const body = [
    h('h2', {}, t.name || '(unnamed)', t.enabled === false ? h('span', { class: 'badge err' }, 'disabled') : h('span', { class: 'badge ai-team' }, 'enabled')),
    h('div', { class: 'grid2' },
      field('Tool name (what Claude calls)', bindInput(t, 'name', { mono: true, rerenderList: true, onChange: (v) => renameTool(t, v) }), 'Letters, digits and underscores.'),
      field('Type', kindSel)),
    bindCheck(t, 'enabled', 'Enabled (offered to Claude)'),
    field('Description Claude sees', bindInput(t, 'description', { multiline: true, rows: 9 }),
      'This text decides when Claude chooses the tool. Say what it is for and how to phrase requests.'),
  ];

  if (isChat) {
    const provSel = h('select', { onchange: (e) => { t.provider = e.target.value; markDirty(); renderToolListOnly(); } },
      providers.map(([id, p]) => h('option', { value: id }, `${p.label} (${id})`)));
    provSel.value = t.provider;
    const key = S.keys[S.config.providers[t.provider]?.env_var];
    body.push(
      h('div', { class: 'section-t' }, 'Model'),
      h('div', { class: 'grid3' },
        field('Provider', provSel, key?.set ? `Key set ${key.hint}` : 'No API key set: see Providers & keys'),
        field('Model id', bindInput(t, 'model', { mono: true, rerenderList: true })),
        field('Fallback model', bindInput(t, 'fallback_model', { mono: true, placeholder: 'none' }), 'Tried once if the model is down or rate limited.')),
      field('Fallback when images are attached', bindInput(t, 'image_fallback_model', { mono: true, placeholder: 'none' }), 'Used if the main model rejects images.'),
      h('div', { class: 'section-t' }, 'Prompt'),
      field('System prompt', bindInput(t, 'system_prompt', { multiline: true, rows: 4, placeholder: 'Empty = no system message' })),
      h('div', { class: 'section-t' }, 'Inputs Claude can pass'),
      bindCheck(t, 'accepts_files', 'file_paths: read local text files and attach them'),
      bindCheck(t, 'accepts_code_context', 'code_context: paste code or a diff'),
      bindCheck(t, 'expose_system_prompt', 'system_prompt: let Claude override the system prompt per call'),
      h('div', { class: 'hint' }, 'query, image_paths and model are always available.'));
  } else {
    const chatTools = tools().filter((x) => x !== t && (x.kind ?? 'chat') === 'chat');
    body.push(h('div', { class: 'section-t' }, 'Ask these tools in parallel'),
      ...chatTools.map((x) => h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: (t.members ?? []).includes(x.name), onchange: (e) => {
          t.members = e.target.checked ? [...(t.members ?? []), x.name] : t.members.filter((m) => m !== x.name);
          markDirty(); renderToolListOnly();
        } }), `${x.name} `, h('span', { class: 'hint' }, `${S.config.providers[x.provider]?.label ?? ''} · ${x.model}`))),
      h('div', { class: 'hint' }, 'Each member uses its own model and prompt. Files go only to members that accept files.'));
  }

  body.push(h('div', { class: 'actions' },
    h('button', { class: 'ghost', onclick: () => {
      const copy = JSON.parse(JSON.stringify(t));
      let n = 2; while (tools().some((x) => x.name === `${t.name}_${n}`)) n++;
      copy.name = `${t.name}_${n}`;
      tools().splice(S.selTool + 1, 0, copy); S.selTool++; markDirty(); renderTools();
    } }, 'Duplicate'),
    h('button', { class: 'danger', onclick: () => {
      if (!confirm(`Delete the tool "${t.name}"? It is removed from tools.json when you save.`)) return;
      tools().splice(S.selTool, 1);
      for (const p of tools()) if (p.kind === 'parallel') p.members = (p.members ?? []).filter((m) => m !== t.name);
      S.selTool = Math.max(0, S.selTool - 1); markDirty(); renderTools();
    } }, 'Delete tool')));
  ed.replaceChildren(...body);
}

$('#addTool').addEventListener('click', () => {
  const firstProv = Object.keys(S.config.providers)[0];
  let n = 1; while (tools().some((t) => t.name === `new_tool_${n}`)) n++;
  tools().push({
    name: `new_tool_${n}`, enabled: true, kind: 'chat', provider: firstProv, model: '', fallback_model: '', image_fallback_model: '',
    system_prompt: 'You are a helpful assistant. Answer concisely.', expose_system_prompt: false, accepts_files: false, accepts_code_context: false,
    description: 'Describe when Claude should use this tool and how to phrase the query.',
  });
  S.selTool = tools().length - 1; S.testResult = null; markDirty(); renderTools();
});

// ---- test runner ------------------------------------------------------------
function renderToolTest() {
  const pane = $('#toolTest');
  const t = tools()[S.selTool];
  if (!t) { pane.replaceChildren(); return; }
  const saved = savedTool(t.name);
  const changed = !saved || JSON.stringify(saved) !== JSON.stringify(t);
  const isChat = (t.kind ?? 'chat') === 'chat';
  const takesFiles = !isChat || t.accepts_files;

  const q = h('textarea', { rows: 6, placeholder: 'What should the tool be asked? e.g. "Reply with one sentence: what are you good at?"' });
  const files = takesFiles ? h('textarea', { rows: 2, placeholder: 'C:\\path\\to\\file.py (one per line)' }) : null;
  const code = isChat && t.accepts_code_context ? h('textarea', { rows: 3, placeholder: 'Optional code or diff' }) : null;
  const imgs = h('textarea', { rows: 2, placeholder: 'C:\\path\\to\\screenshot.png or https://… (one per line)' });
  const lines = (el) => (el?.value ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

  const run = h('button', { class: 'primary', disabled: S.testing || !saved || saved.enabled === false, onclick: async () => {
    if (!q.value.trim()) return toast('Type a query first.', true);
    const args = { query: q.value };
    if (files && lines(files).length) args.file_paths = lines(files);
    if (code && code.value.trim()) args.code_context = code.value;
    if (lines(imgs).length) args.image_paths = lines(imgs);
    S.testing = true; S.testResult = null; renderToolTest();
    S.testResult = { ...(await studio.callTool(t.name, args)), tool: t.name };
    S.testing = false; renderToolTest();
  } }, S.testing ? 'Running…' : 'Run test');

  const r = S.testResult?.tool === t.name ? S.testResult : null;
  const live = S.liveSchema?.find((x) => x.name === t.name);
  pane.replaceChildren(...[
    h('div', { class: 'pane-head' }, h('h3', {}, 'Test run'), h('span', { class: 'hint' }, 'Runs the real server over MCP')),
    !saved ? h('div', { class: 'hint', style: 'color:var(--warn)' }, 'Save this new tool before testing it.')
      : saved.enabled === false ? h('div', { class: 'hint', style: 'color:var(--warn)' }, 'This tool is disabled in the saved config.')
      : changed ? h('div', { class: 'hint', style: 'color:var(--warn)' }, 'You have unsaved edits: the test uses the saved version.') : null,
    field('query', q), files ? field('file_paths', files) : null, code ? field('code_context', code) : null, field('image_paths', imgs),
    h('div', { style: 'display:flex;gap:8px' }, run,
      h('button', { class: 'ghost', onclick: async () => {
        const res = await studio.listServerTools();
        if (!res.ok) return toast(`Server failed to start: ${res.error}`, true);
        S.liveSchema = res.tools; renderToolTest();
      } }, 'What Claude sees')),
    r ? h('div', { class: 'result-head' }, h('span', { class: `status ${r.ok ? 'done' : 'error'}` }), r.ok ? 'Success' : 'Error', ' · ', fmtDur(r.durationMs)) : null,
    r ? h('pre', {}, r.text || '(empty)') : null,
    r?.log ? h('details', {}, h('summary', {}, 'Server log'), h('pre', { class: 'schema' }, r.log)) : null,
    S.liveSchema ? h('details', { open: true }, h('summary', {}, live ? 'Live tool definition from the server' : 'Not offered by the server (disabled or unsaved)'),
      live ? h('pre', { class: 'schema' }, JSON.stringify({ name: live.name, description: live.description, inputSchema: live.inputSchema }, null, 2)) : null) : null,
  ].filter(Boolean));
}

// ---- providers & keys ---------------------------------------------------------
function renderProviders() {
  const list = $('#providerList');
  const entries = Object.entries(S.config.providers);
  list.replaceChildren(...entries.map(([id, p]) => {
    const usedBy = tools().filter((t) => t.provider === id).map((t) => t.name);
    const key = S.keys[p.env_var];
    const keyInput = h('input', { type: 'password', placeholder: key?.set ? 'Paste a new key to replace' : 'Paste API key', autocomplete: 'off' });
    const idInput = h('input', { value: id, class: 'mono', onchange: (e) => {
      const nid = e.target.value.trim();
      if (!nid || nid === id || S.config.providers[nid]) { e.target.value = id; return; }
      S.config.providers = Object.fromEntries(Object.entries(S.config.providers).map(([k, v]) => [k === id ? nid : k, v]));
      for (const t of tools()) if (t.provider === id) t.provider = nid;
      markDirty(); renderProviders(); renderTools();
    } });
    const saveKey = async (value) => {
      const res = await studio.setKey(p.env_var, value);
      S.keys = Object.fromEntries(res.map((k) => [k.name, k]));
      renderProviders(); renderToolEditor();
      toast(value ? `${p.env_var} saved to .env` : `${p.env_var} cleared`);
    };
    return h('div', { class: 'prov' },
      field('Id', idInput), field('Label', bindInput(p, 'label', {})), field('Base URL (OpenAI-compatible)', bindInput(p, 'base_url', { mono: true })),
      field('Key variable', bindInput(p, 'env_var', { mono: true })),
      h('div', { class: 'keyrow' },
        h('span', { class: `state ${key?.set ? 'set' : 'unset'}` }, key?.set ? `● Key set ${key.hint}` : p.env_var in S.keys ? '○ No key set' : '○ Save the config to check this key'),
        keyInput,
        h('button', { class: 'small', onclick: () => keyInput.value.trim() ? saveKey(keyInput.value.trim()) : toast('Paste a key first.', true) }, 'Save key'),
        key?.set ? h('button', { class: 'small', onclick: () => confirm(`Remove ${p.env_var} from .env?`) && saveKey('') }, 'Clear') : null,
        h('span', { class: 'uses' }, usedBy.length ? `Used by ${usedBy.join(', ')}` : 'Not used by any tool'),
        usedBy.length ? null : h('button', { class: 'danger small', onclick: () => {
          delete S.config.providers[id]; markDirty(); renderProviders(); renderTools();
        } }, 'Remove')));
  }));
}

$('#addProvider').addEventListener('click', () => {
  let n = 1; while (S.config.providers[`provider${n}`]) n++;
  S.config.providers[`provider${n}`] = { label: `Provider ${n}`, base_url: 'https://', env_var: `PROVIDER${n}_API_KEY` };
  markDirty(); renderProviders();
});

// =============================================================================
// Call log
// =============================================================================
async function renderCalls() {
  const calls = await studio.recentCalls();
  const by = {};
  for (const c of calls) {
    const b = (by[c.provider] ??= { n: 0, err: 0, ms: 0 });
    b.n++; b.ms += c.duration_ms ?? 0; if (!c.ok) b.err++;
  }
  $('#callStats').replaceChildren(...Object.entries(by).map(([p, b]) =>
    h('span', { class: 'chip' }, h('b', {}, p), ` ${b.n} calls · ${b.err} errors · avg ${fmtDur(b.ms / b.n)}`)));
  $('#callRows').replaceChildren(...(calls.length ? calls.map((c) => h('tr', {},
    h('td', {}, `${new Date(c.ts).toLocaleDateString()} ${fmtTime(c.ts)}`),
    h('td', { class: 'mono' }, c.tool), h('td', { class: 'mono' }, c.caller !== c.tool ? c.caller : '—'),
    h('td', {}, c.provider), h('td', { class: 'mono' }, c.model),
    h('td', { class: c.ok ? (c.used_fallback ? 'fb' : 'ok') : 'bad' }, c.ok ? (c.used_fallback ? 'ok (fallback)' : 'ok') : 'error'),
    h('td', {}, fmtDur(c.duration_ms)),
    h('td', { class: 'hint' }, `${c.query_chars} chars${c.files ? ` · ${c.files} files` : ''}${c.images ? ` · ${c.images} images` : ''}`)))
    : [h('tr', {}, h('td', { colspan: 8, class: 'hint' }, 'No calls logged yet. Calls appear here once Claude (or a test run) uses an ai-team tool.'))]));
}
setInterval(() => { if (S.view === 'calls') renderCalls(); }, 3000);

// ---- boot --------------------------------------------------------------------
loadConfig().catch((err) => toast(`Could not load tools.json: ${err.message}`, true));
loadSessions();
