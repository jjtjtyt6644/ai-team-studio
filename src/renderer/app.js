/* AI Team Studio renderer. Talks to the main process only through window.studio. */
{
const $ = (sel, root = document) => root.querySelector(sel);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    if (v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v);
  }
  for (const kid of kids) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}

// ---- icons (stroke paths, 24px grid) ------------------------------------------
const ICON = {
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  terminal: 'M4 17l6-5-6-5M12 19h8',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  agent: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  spark: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
  plug: 'M9 7V3M15 7V3M6 7h12v4a6 6 0 0 1-12 0zM12 17v4',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  ask: 'M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V14M12 18h.01',
  tool: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
  main: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z',
  check: 'M5 12.5l4.5 4.5L19 7',
  x: 'M6 6l12 12M18 6L6 18',
  chev: 'M9 6l6 6-6 6',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
};
const icon = (name, cls) => { const el = s('svg', { viewBox: '0 0 24 24', class: cls ?? null, 'aria-hidden': 'true' }); el.append(s('path', { d: ICON[name] })); return el; };
function toolIcon(ev) {
  const c = cat(ev);
  if (c === 'ai') return 'spark';
  if (c === 'agent') return 'agent';
  if (c === 'mcp') return 'plug';
  const n = ev.name;
  if (/^(Bash|PowerShell|Monitor)$/.test(n)) return 'terminal';
  if (/^(Read|NotebookRead)$/.test(n)) return 'file';
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(n)) return 'edit';
  if (/^(Grep|Glob|ToolSearch)$/.test(n)) return 'search';
  if (/^Web/.test(n)) return 'globe';
  if (/^(TodoWrite|Task(Create|Update|List))/.test(n)) return 'list';
  if (n === 'AskUserQuestion') return 'ask';
  return 'tool';
}

// ---- formatting ---------------------------------------------------------------
const fmtTime = (ts) => (ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
function fmtDur(ms) {
  if (ms == null || isNaN(ms)) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
  return `${Math.floor(ms / 3_600_000)}h ${Math.round((ms % 3_600_000) / 60_000)}m`;
}
function fmtAgo(ms) {
  const d = Date.now() - ms;
  if (d < 60_000) return 'just now';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  return new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' });
}
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Small, safe markdown: text is escaped first, then a few patterns become tags. */
function md(text) {
  const inline = (t) => esc(t)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>');
  const out = [];
  const lines = String(text).split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
    } else if (/^#{1,6}\s/.test(line)) {
      out.push(`<h4>${inline(line.replace(/^#+\s/, ''))}</h4>`); i++;
    } else if (/^\s*([-*]|\d+\.)\s/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(/^\s*([-*]|\d+\.)\s/, ''))}</li>`);
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
    } else if (/^\|.*\|\s*$/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().slice(1, -1).split('|').map((c) => c.trim());
      const body = rows.filter((r) => !/^\|[\s:|-]+\|\s*$/.test(r));
      out.push(`<table>${body.map((r, n) => `<tr>${cells(r).map((c) => (n ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`)).join('')}</tr>`).join('')}</table>`);
    } else if (!line.trim()) { i++; }
    else {
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(```|#{1,6}\s|\s*([-*]|\d+\.)\s|\|)/.test(lines[i])) buf.push(inline(lines[i++]));
      out.push(`<p>${buf.join('<br>')}</p>`);
    }
  }
  const div = h('div', { class: 'md' });
  div.innerHTML = out.join('');
  return div;
}

/** Entrance animations play when `key` changes; same-key re-renders stay calm. */
function enter(el, key) {
  el.classList.toggle('calm', el.dataset.enterKey === String(key));
  el.dataset.enterKey = String(key);
  return el;
}

let toastTimer;
function toast(msg, isErr = false) {
  const t = $('#toast');
  t.replaceChildren(icon(isErr ? 'x' : 'check'), msg);
  t.querySelector('svg').setAttribute('style', 'width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2.5');
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

/** Tween a number inside el from its previous value. */
function countTo(el, value) {
  const from = Number(el.dataset.v ?? 0);
  el.dataset.v = value;
  if (reduceMotion || from === value) { el.textContent = value.toLocaleString(); return; }
  const t0 = performance.now(), dur = 600;
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur), e = 1 - (1 - p) ** 3;
    el.textContent = Math.round(from + (value - from) * e).toLocaleString();
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const S = {
  server: null, config: null, saved: '', keys: {}, selTool: 0, testResult: null, testing: false, liveSchema: null,
  sessions: [], listAnimated: false, openGroups: new Set(), session: null, file: null, selAgent: 'main', expanded: new Set(), fullResult: new Set(),
  seen: new Set(), seenBars: new Set(), figs: {}, seenCalls: new Set(), callsLoaded: false,
  filters: { user: true, text: true, thinking: true, tool: true }, view: 'activity', tlLimit: {}, dirty: false, openMsgs: new Set(),
};

// ---- logo copies & tabs -----------------------------------------------------------
for (const mark of document.querySelectorAll('.welcome-mark')) {
  const copy = $('#logo').cloneNode(true);
  copy.removeAttribute('id');
  copy.setAttribute('class', 'logo welcome-mark');
  mark.replaceWith(copy);
}
function moveInk() {
  const b = $('#tabs button.active'), ink = $('#tabInk');
  ink.style.left = `${b.offsetLeft + 10}px`;
  ink.style.width = `${b.offsetWidth - 20}px`;
}
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (!b) return;
  S.view = b.dataset.view;
  document.body.classList.toggle('on-agent', S.view === 'agent');
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${S.view}`));
  moveInk();
  if (S.view === 'calls') renderCalls();
  if (S.view === 'activity' && S.dirty) { S.dirty = false; renderSession(true); }
});
let resizeT;
addEventListener('resize', () => { moveInk(); clearTimeout(resizeT); resizeT = setTimeout(() => $('#sessionMain .lanes')?._draw?.(), 120); });
document.fonts.ready.then(moveInk);

// =============================================================================
// Activity
// =============================================================================
const isLive = (x) => Date.now() - x.mtime < 120_000;
const AI = () => S.server?.name ?? 'ai-team';
const cat = (ev) => (ev.category === 'agent' ? 'agent' : ev.category === 'mcp' ? (ev.server === AI() ? 'ai' : 'mcp') : 'tool');
const CAT_LABEL = { ai: 'Your AI tools', agent: 'Subagent', mcp: 'Other MCP', tool: 'Built-in tool', think: 'Reasoning' };

async function loadSessions() {
  S.sessions = await studio.listSessions();
  renderSessionList();
}

function dayGroup(ms) {
  const d = new Date(ms), now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ms >= start) return 'Today';
  if (ms >= start - 86_400_000) return 'Yesterday';
  if (ms >= start - 6 * 86_400_000) return 'This week';
  return d.toLocaleDateString([], { month: 'long', year: 'numeric' });
}

/** Sessions with the same title in the same folder are one conversation split by
 *  compaction or "continue": group them, newest part first. */
function groupSessions(items) {
  const groups = new Map();
  for (const x of items) {
    const name = x.title || x.lastPrompt || x.sessionId;
    const key = `${name}\u0000${x.cwd}`;
    if (!groups.has(key)) groups.set(key, { key, name, parts: [] });
    groups.get(key).parts.push(x);
  }
  return [...groups.values()].map((g) => ({ ...g, latest: g.parts[0] })); // parts already newest-first
}

function renderSessionList() {
  const q = $('#sessionSearch').value.toLowerCase();
  const list = $('#sessionList');
  const items = S.sessions.filter((x) => !q || `${x.title} ${x.lastPrompt} ${x.cwd}`.toLowerCase().includes(q));
  const out = [];
  let day = '';
  groupSessions(items).forEach((g, i) => {
    const x = g.latest;
    const d = dayGroup(x.mtime);
    if (d !== day) { day = d; out.push(h('div', { class: 'group-label' }, d)); }
    const multi = g.parts.length > 1;
    const open = S.openGroups.has(g.key);
    const inGroup = g.parts.some((p) => p.file === S.file);
    const anim = S.listAnimated ? 'animation:none' : `--i:${Math.min(i, 20)}`;
    out.push(h('div', {
      class: 'session-item' + ((multi ? inGroup && !open : x.file === S.file) ? ' selected' : '') + (multi ? ' grouped' : ''), style: anim,
      onclick: () => { if (multi) { open ? S.openGroups.delete(g.key) : S.openGroups.add(g.key); if (!inGroup) openSession(x.file); else renderSessionList(); } else openSession(x.file); },
    },
      h('div', { class: 't' }, g.parts.some(isLive) ? h('span', { class: 'live-dot', title: 'Live' }) : null, h('span', {}, g.name),
        multi ? h('span', { class: 'parts', title: 'This conversation was split into parts when Claude compacted or continued it' }, `${g.parts.length} parts`, icon('chev', 'chev' + (open ? ' open' : ''))) : null),
      h('div', { class: 'm' }, h('span', {}, fmtAgo(x.mtime)), g.parts.some((p) => p.hasSubagents) ? h('span', {}, 'subagents') : null,
        h('span', { title: x.cwd }, (x.cwd || '').split(/[\\/]/).pop()))));
    if (multi && open) {
      g.parts.forEach((p, n) => out.push(h('div', { class: 'session-part' + (p.file === S.file ? ' selected' : ''), onclick: () => openSession(p.file) },
        h('b', {}, `Part ${g.parts.length - n}`), h('span', {}, n === 0 ? 'latest' : fmtAgo(p.mtime)), h('span', {}, `${Math.round(p.size / 1024).toLocaleString()} KB`))));
    }
  });
  if (!items.length) out.push(h('p', { class: 'hint', style: 'padding:16px' }, q ? 'No sessions match that search.' : 'No Claude Code sessions found yet.'));
  list.replaceChildren(...out);
  S.listAnimated = true;
}

async function openSession(file) {
  S.file = file;
  S.selAgent = 'main';
  S.expanded.clear(); S.fullResult.clear(); S.seen.clear(); S.seenBars.clear(); S.figs = {}; S.openMsgs.clear(); S.tlSig = null;
  S.laneZoom = null; S.laneLeft = null; S.laneAtEnd = true; S.tlLimit = {};
  S.session = await studio.openSession(file);
  // Older events appear instantly; only the latest few animate in.
  for (const a of S.session.agents) a.events.forEach((e, i) => { if (i < a.events.length - 12) S.seen.add(`${a.id}:${i}`); });
  renderSessionList();
  renderSession(false);
}

let renderTimer = null, lastRender = 0;
function scheduleRender() {
  if (renderTimer) return;
  const wait = Math.max(0, 1000 - (performance.now() - lastRender));
  renderTimer = setTimeout(() => { renderTimer = null; lastRender = performance.now(); if (S.view === 'activity') renderSession(true); else S.dirty = true; }, wait);
}
studio.onSessionUpdate((snap) => {
  if (snap.file !== S.file) return;
  S.session = snap;
  scheduleRender();
  const item = S.sessions.find((x) => x.file === snap.file);
  if (item) item.mtime = Date.now();
});

const agentById = (id) => S.session?.agents.find((a) => a.id === id);
const agentName = (a) => (a.id === 'main' ? 'Main agent' : a.description || a.agentType || a.id);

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

function totals() {
  const t = { tools: 0, thinking: 0, errors: 0, running: 0, ai: 0, first: Infinity, last: 0 };
  for (const a of S.session.agents) {
    t.tools += a.stats.tools; t.thinking += a.stats.thinking; t.errors += a.stats.errors; t.running += a.stats.running;
    t.ai += a.stats.byServer[AI()] ?? 0;
    if (a.firstTs) t.first = Math.min(t.first, +new Date(a.firstTs));
    if (a.lastTs) t.last = Math.max(t.last, +new Date(a.lastTs));
  }
  return t;
}

function renderSession(isUpdate) {
  const snap = S.session;
  const root = $('#sessionMain');
  if (!snap) return;
  const prevTl = $('.timeline', root);
  const prev = prevTl ? { top: prevTl.scrollTop, height: prevTl.scrollHeight, atBottom: prevTl.scrollHeight - prevTl.scrollTop - prevTl.clientHeight < 80 } : null;

  const t = totals();
  const live = t.running > 0 || Date.now() - t.last < 120_000;
  document.body.classList.toggle('live', live);
  $('#brandSub').textContent = t.running ? 'Claude is working…' : live ? 'Session is live' : 'Watching Claude work';

  const a = agentById(S.selAgent) ?? agentById('main');
  const last = a?.events[a.events.length - 1];
  const sig = `${S.file}|${a?.id}|${a?.events.length}|${last?.status}|${last?.endTs}|${JSON.stringify(S.filters)}|${S.tlLimit[a?.id]}`;
  const keepTl = isUpdate && prevTl && sig === S.tlSig;
  S.tlSig = sig;
  const lanes = renderLanes();
  enter(root, `${S.file}|${S.selAgent}`).replaceChildren(h('div', { class: 'hero' }, renderFigures(snap, t, live), lanes), h('div', { class: 's-body' }, renderTree(), keepTl ? prevTl : renderTimeline(live)));
  lanes._draw?.();

  const tl = $('.timeline', root);
  if (keepTl) { tl.scrollTop = prev.atBottom ? tl.scrollHeight : prev.top; return; } // same DOM, same place
  tl.style.scrollBehavior = 'auto';
  if (S.keepTop && prev) { tl.scrollTop = tl.scrollHeight - prev.height + prev.top; S.keepTop = false; }
  else if (isUpdate && prev) tl.scrollTop = prev.atBottom ? tl.scrollHeight : prev.top;
  else tl.scrollTop = tl.scrollHeight;
  tl.style.scrollBehavior = '';
  tl.addEventListener('scroll', () => {
    const j = $('.jump', tl);
    if (j) j.style.display = tl.scrollHeight - tl.scrollTop - tl.clientHeight > 300 ? '' : 'none';
  });
  tl.dispatchEvent(new Event('scroll'));
}

function renderFigures(snap, t, live) {
  const fig = (key, value) => {
    const b = h('b', { 'data-v': S.figs[key] ?? 0 }, (S.figs[key] ?? 0).toLocaleString());
    S.figs[key] = value;
    requestAnimationFrame(() => countTo(b, value));
    return b;
  };
  const item = S.sessions.find((x) => x.file === snap.file);
  const folder = (item?.cwd || '').split(/[\\/]/).pop();
  return h('div', { class: 'figures' },
    h('h1', {}, live ? h('span', { class: 'live-dot', title: 'Live' }) : null, h('span', {}, snap.title || 'Untitled session')),
    h('button', { class: 'ask-agent', title: 'Open the Agent with this session attached', onclick: () => window.askAgentAbout?.(S.file) }, icon('spark'), 'Ask the Agent'),
    h('div', { class: 'when' }, `${t.last ? `Last activity ${fmtAgo(t.last)}` : ''}${folder ? ` · ${folder}` : ''}`),
    h('div', { class: 'big' }, fig('tools', t.tools), h('span', {}, 'tool calls')),
    h('div', { class: 'minis' },
      h('div', { class: 'mini' }, fig('agents', snap.agents.length - 1), h('span', {}, 'subagents')),
      h('div', { class: 'mini' }, fig('ai', t.ai), h('span', {}, `${AI()} calls`)),
      h('div', { class: 'mini' }, fig('think', t.thinking), h('span', {}, 'reasoning steps')),
      t.running ? h('div', { class: 'mini' }, fig('run', t.running), h('span', {}, 'running now'))
        : t.errors ? h('div', { class: 'mini alert' }, fig('err', t.errors), h('span', {}, 'tool errors'))
        : h('div', { class: 'mini' }, h('b', {}, isFinite(t.first) ? fmtDur(t.last - t.first) : '—'), h('span', {}, 'start to finish'))));
}

function renderLanes() {
  const rows = orderedAgents();
  const wrap = h('div', { class: 'lanes' });
  const zoomBtn = (label, title, fn) => h('button', { class: 'zbtn', title, onclick: fn }, label);
  const zoom = (f) => { S.laneZoom = Math.max(1, Math.min(60, (S.laneZoom ?? S.laneAutoZoom ?? 1) * f)); S.laneAnchor = 'keep'; wrap._draw(); };
  wrap.append(h('div', { class: 'lanes-head' }, h('h3', {}, 'How the work unfolded'),
    h('div', { class: 'legend' }, ...['ai', 'agent', 'mcp', 'think', 'tool'].map((c) => h('span', {}, h('i', { style: `background:var(--s-${c})` }), CAT_LABEL[c]))),
    h('div', { class: 'zoom' }, zoomBtn(icon('minus'), 'Zoom out', () => zoom(1 / 1.6)), zoomBtn('Fit', 'Show the whole session', () => { S.laneZoom = 1; wrap._draw(); }), zoomBtn(icon('plus'), 'Zoom in (or Ctrl + scroll)', () => zoom(1.6)))));
  const times = [];
  let nBars = 0;
  for (const { a } of rows) for (const e of a.events) {
    if (e.ts) times.push(+new Date(e.ts)); if (e.endTs) times.push(+new Date(e.endTs));
    if (e.ts && (e.kind === 'tool' || e.kind === 'thinking')) nBars++;
  }
  if (!times.length) { wrap.append(h('p', { class: 'hint' }, 'No tool calls yet.')); return wrap; }
  if (rows.some(({ a }) => a.stats.running)) times.push(Date.now());
  times.sort((x, y) => x - y);
  const t0 = times[0], t1 = times[times.length - 1];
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
  const labels = h('div', { class: 'lane-labels' });
  const scroll = h('div', { class: 'lane-scroll' });
  wrap.append(h('div', { class: 'lane-body' }, labels, scroll));
  scroll.addEventListener('scroll', () => { S.laneLeft = scroll.scrollLeft; S.laneAtEnd = scroll.scrollWidth - scroll.scrollLeft - scroll.clientWidth < 24; });
  scroll.addEventListener('wheel', (ev) => {
    if (ev.ctrlKey) { ev.preventDefault(); S.laneMouse = ev.clientX - scroll.getBoundingClientRect().left; zoom(ev.deltaY < 0 ? 1.25 : 0.8); }
    else if (!ev.shiftKey && Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && scroll.scrollWidth > scroll.clientWidth) { ev.preventDefault(); scroll.scrollLeft += ev.deltaY; }
  }, { passive: false });
  // Drag to pan when zoomed in.
  scroll.addEventListener('pointerdown', (ev) => {
    if (scroll.scrollWidth <= scroll.clientWidth || ev.button !== 0) return;
    const x0 = ev.clientX, l0 = scroll.scrollLeft;
    let moved = false;
    const move = (m) => { if (Math.abs(m.clientX - x0) > 3) moved = true; scroll.scrollLeft = l0 - (m.clientX - x0); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); if (moved) addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true }); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });

  wrap._draw = () => {
    const fitW = Math.max(240, scroll.clientWidth || 600);
    // Auto zoom: give each bar about 9px, so a long session scrolls instead of squashing.
    S.laneAutoZoom = Math.max(1, Math.min(60, (nBars * 9) / fitW));
    const z = S.laneZoom ?? S.laneAutoZoom;
    const oldW = +scroll.dataset.w || 0, oldLeft = scroll.scrollLeft;
    const width = Math.round(fitW * z);
    const rowH = Math.max(40, Math.min(64, Math.floor(((wrap.clientHeight || 300) - 90) / rows.length)));
    const H = rows.length * rowH + 26;
    const x = (t) => 6 + (virt(t) / vspan) * (width - 14);
    const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H });
    labels.replaceChildren(...rows.map(({ a, depth }) => h('div', {
      class: 'lane-name' + (a.id === S.selAgent ? ' sel' : ''), style: `height:${rowH}px;padding-left:${10 + depth * 14}px`, title: agentName(a), onclick: () => selectAgent(a.id),
    }, depth ? h('span', { class: 'lane-indent' }, '↳') : null, h('span', { class: 'lane-n' }, agentName(a)), h('small', {}, `${a.stats.tools} calls`))));
    rows.forEach(({ a }, i) => svg.append(s('rect', { class: 'lane-bg' + (a.id === S.selAgent ? ' sel' : ''), x: 0, y: i * rowH + 2, width, height: rowH - 4, rx: 10, onclick: () => selectAgent(a.id) })));
    // Time axis: a tick roughly every 150px.
    let lastX = -1e9;
    for (const t of times) {
      const tx = x(t);
      if (tx - lastX < 150 || tx > width - 140) continue;
      lastX = tx;
      svg.append(s('line', { class: 'lane-tick', x1: tx, x2: tx, y1: 0, y2: H - 22 }));
      svg.append(s('text', { class: 'lane-axis', x: tx + 4, y: H - 6 }, fmtTime(t)));
    }
    svg.append(s('text', { class: 'lane-axis', x: width - 6, y: H - 6, 'text-anchor': 'end' }, fmtTime(t1)));
    for (const g of gaps) {
      const gx = (x(g.a) + x(g.b)) / 2;
      const grp = s('g', { class: 'lane-gap' });
      grp.append(s('line', { x1: gx, x2: gx, y1: 0, y2: H - 22 }), s('title', {}, `Idle for ${fmtDur(g.b - g.a)} (squeezed so the busy parts get the room)`));
      svg.append(grp);
    }
    rows.forEach(({ a }, i) => {
      const y = i * rowH;
      const pick = () => selectAgent(a.id);
      a.events.forEach((e, n) => {
        if (!e.ts || (e.kind !== 'tool' && e.kind !== 'thinking')) return;
        const key = `${a.id}:${n}`;
        const fresh = !S.seenBars.has(key);
        S.seenBars.add(key);
        const start = +new Date(e.ts);
        if (e.kind === 'thinking') {
          svg.append(s('rect', { class: 'bar' + (fresh ? ' new' : ''), x: x(start) - 1.5, y: y + rowH * 0.3, width: 3, height: rowH * 0.4, rx: 1.5, style: 'fill:var(--s-think)' }));
          return;
        }
        const end = e.endTs ? +new Date(e.endTs) : e.status === 'running' ? Date.now() : start;
        const c = cat(e);
        const r = s('rect', {
          class: 'bar' + (fresh ? ' new' : '') + (e.status === 'running' ? ' running' : '') + (e.status === 'error' ? ' err' : ''),
          x: x(start), y: y + 9, width: Math.max(5, x(end) - x(start)), height: rowH - 18, rx: 4,
          style: `fill:var(--s-${c});cursor:pointer;animation-delay:${fresh ? Math.min(n, 30) * 12 : 0}ms`, onclick: pick,
        });
        r.append(s('title', {}, `${e.category === 'mcp' ? `${e.server} · ${e.tool}` : e.name}\n${e.summary}\n${fmtTime(e.ts)} · ${fmtDur(end - start)}${e.status === 'error' ? ' · failed' : ''}`));
        svg.append(r);
      });
    });
    scroll.replaceChildren(svg);
    scroll.dataset.w = width;
    // Keep the view steady: follow the latest work, or hold the spot the user scrolled to.
    if (S.laneAnchor === 'keep' && oldW) {
      const m = S.laneMouse ?? scroll.clientWidth / 2;
      scroll.scrollLeft = ((oldLeft + m) / oldW) * width - m;
    } else if (S.laneLeft == null || S.laneAtEnd) scroll.scrollLeft = width;
    else scroll.scrollLeft = S.laneLeft;
    S.laneAnchor = null; S.laneMouse = null;
    S.laneLeft = scroll.scrollLeft; S.laneAtEnd = scroll.scrollWidth - scroll.scrollLeft - scroll.clientWidth < 24;
    wrap.classList.toggle('scrollable', width > fitW + 2);
  };
  return wrap;
}

function selectAgent(id) {
  S.selAgent = id;
  const a = agentById(id);
  if (a) a.events.forEach((e, i) => { if (i < a.events.length - 12) S.seen.add(`${a.id}:${i}`); });
  renderSession(false);
}

function renderTree() {
  const tree = h('div', { class: 'tree' }, h('h3', {}, 'Agents'));
  for (const { a, depth } of orderedAgents()) {
    const ai = a.stats.byServer[AI()] ?? 0;
    tree.append(h('div', {
      class: 'node' + (a.id === S.selAgent ? ' selected' : '') + (depth ? ' child' : ''), style: `margin-left:${depth * 16}px`,
      onclick: () => selectAgent(a.id),
    },
      h('div', { class: 'n' }, icon(depth ? 'agent' : 'main'), h('span', {}, agentName(a))),
      h('div', { class: 'd' }, a.id === 'main' ? a.model : [a.agentType, a.model].filter(Boolean).join(' · ')),
      h('div', { class: 'c' },
        h('span', { class: 'tag' }, `${a.stats.tools} tools`),
        ai ? h('span', { class: 'tag' }, h('i', { style: 'background:var(--s-ai)' }), `${ai} ${AI()}`) : null,
        a.stats.agents ? h('span', { class: 'tag' }, h('i', { style: 'background:var(--s-agent)' }), `${a.stats.agents} subagents`) : null,
        a.stats.errors ? h('span', { class: 'tag bad' }, `${a.stats.errors} failed`) : null,
        a.stats.running ? h('span', { class: 'tag run' }, 'running') : null)));
  }
  return tree;
}

function renderTimeline(live) {
  const a = agentById(S.selAgent) ?? agentById('main');
  const tl = h('div', { class: 'timeline' });
  if (!a) return tl;
  const f = S.filters;
  const chip = (key, label, color) => h('button', { class: 'chip' + (f[key] ? ' on' : ''), 'aria-pressed': String(f[key]), onclick: () => { f[key] = !f[key]; renderSession(true); } },
    color ? h('i', { style: `background:${color}` }) : null, label);
  tl.append(h('div', { class: 'tl-bar' },
    h('h3', {}, agentName(a)),
    chip('user', 'Prompts'), chip('text', 'Replies'), chip('thinking', 'Reasoning', 'var(--s-think)'), chip('tool', 'Tool calls'),
    a.id !== 'main' && a.parentId ? h('button', { class: 'chip', onclick: () => selectAgent(a.parentId) }, '↑ Back to parent') : null));

  // Count tool calls per turn for the dividers.
  const turnStats = [];
  let turn = -1;
  a.events.forEach((ev) => {
    if (ev.kind === 'user' && ev.text) { turn++; turnStats[turn] = { tools: 0, start: ev.ts, end: ev.ts }; }
    else if (turn >= 0) { if (ev.kind === 'tool') turnStats[turn].tools++; turnStats[turn].end = ev.endTs ?? ev.ts ?? turnStats[turn].end; }
  });

  const limit = S.tlLimit[a.id] ?? 250;
  const from = Math.max(0, a.events.length - limit);
  if (from > 0) tl.append(h('button', { class: 'chip earlier', onclick: () => { S.tlLimit[a.id] = limit + 500; S.keepTop = true; renderSession(true); } },
    `Show earlier steps (${from.toLocaleString()} hidden to keep things fast)`));
  let firstUser = true, turnNo = -1, anim = 0;
  a.events.forEach((ev, idx) => {
    if (idx < from) { if (ev.kind === 'user' && ev.text) { turnNo++; firstUser = false; } return; }
    const key = `${a.id}:${idx}`;
    const fresh = !S.seen.has(key);
    S.seen.add(key);
    const row = (...body) => {
      const el = h('div', { class: `ev ${ev.kind}${fresh ? ' new' : ''}`, style: fresh ? `--i:${anim++}` : null }, h('div', { class: 'time' }, fmtTime(ev.ts)), h('div', {}, body));
      tl.append(el);
    };
    if (ev.kind === 'user' && ev.text) {
      turnNo++;
      const st = turnStats[turnNo];
      if (a.id === 'main' || !firstUser) tl.append(h('div', { class: 'turn' }, `Turn ${turnNo + 1}`, st ? ` · ${st.tools} tool call${st.tools === 1 ? '' : 's'} · ${fmtDur(new Date(st.end) - new Date(st.start))}` : ''));
    }
    if (ev.kind === 'note') return row(h('div', { class: 'note' }, ev.text));
    if (!f[ev.kind]) { if (ev.kind === 'user' && ev.text) firstUser = false; return; }
    if (ev.kind === 'user') {
      if (!ev.text) {
        if (ev.contextBlocks.length) row(h('div', { class: 'ctx' }, `Claude Code added ${ev.contextBlocks.length} background note${ev.contextBlocks.length > 1 ? 's' : ''} (${[...new Set(ev.contextBlocks)].join(', ')})`));
        return;
      }
      const who = a.id !== 'main' && firstUser ? 'Task from the parent agent' : 'You';
      firstUser = false;
      return row(longMsg(who, ev.text, key));
    }
    if (ev.kind === 'text') return row(longMsg('Claude', ev.text, key));
    if (ev.kind === 'thinking') {
      return row(h('div', { class: 'think' }, h('span', { class: 'glyph' }, h('i')),
        ev.hidden ? h('span', {}, 'Reasoning step', h('span', { style: 'color:var(--faint)' }, ' · its content is encrypted in the transcript'))
          : h('span', { class: 'txt' }, ev.text)));
    }
    if (ev.kind === 'tool') return row(toolCard(a, ev));
  });
  if (!a.events.length) tl.append(h('p', { class: 'hint', style: 'padding:30px 0' }, 'Nothing recorded for this agent yet.'));
  tl.append(h('button', { class: 'primary small jump', style: 'display:none', onclick: () => { tl.scrollTop = tl.scrollHeight; } },
    live ? 'Jump to latest' : 'Jump to end'));
  return tl;
}

const LONG = 2500;
/** A message row. Long ones show their start; the full text is parsed only when opened. */
function longMsg(who, text, key) {
  const long = text.length > LONG && !S.openMsgs.has(key);
  const box = h('div', { class: 'msg' + (long ? ' clipped' : '') }, h('div', { class: 'who' }, who), md(long ? text.slice(0, LONG) : text));
  if (text.length > LONG) box.append(h('button', { class: 'chip more-btn', onclick: () => {
    if (S.openMsgs.has(key)) S.openMsgs.delete(key); else S.openMsgs.add(key);
    box.replaceWith(longMsg(who, text, key));
  } }, long ? `Show all (${Math.round(text.length / 1000)}k characters)` : 'Show less'));
  return box;
}

function kvList(input) {
  const dl = h('dl', { class: 'kv' });
  for (const [k, v] of Object.entries(input ?? {})) {
    dl.append(h('dt', {}, k), h('dd', {}, typeof v === 'string' ? v : JSON.stringify(v, null, 2)));
  }
  return dl;
}

function toolCard(agent, ev) {
  const key = `${agent.id}:${ev.id}`;
  const open = S.expanded.has(key);
  const dur = ev.endTs ? new Date(ev.endTs) - new Date(ev.ts) : ev.status === 'running' ? Date.now() - new Date(ev.ts) : null;
  const c = cat(ev);
  const name = ev.category === 'mcp' ? ev.tool : ev.category === 'agent' ? (ev.input?.subagent_type ?? 'subagent') : ev.name;
  const via = ev.category === 'mcp' ? ev.server : ev.category === 'agent' ? 'subagent' : null;
  const child = ev.childAgentId && agentById(ev.childAgentId);

  const card = h('div', { class: `card${open ? ' open' : ''}${ev.status === 'running' ? ' running' : ''}`, 'data-cat': c },
    h('div', { class: 'card-h', role: 'button', tabindex: '0', 'aria-expanded': String(open),
      onclick: () => { open ? S.expanded.delete(key) : S.expanded.add(key); renderSession(true); },
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } } },
    h('span', { class: 'ticon' }, icon(toolIcon(ev))),
    h('span', { class: 'name' }, name), via ? h('span', { class: 'via' }, via) : null,
    h('span', { class: 'sum' }, ev.summary),
    h('span', { class: 'dur' }, ev.status === 'running' ? `${fmtDur(dur)}…` : fmtDur(dur)),
    h('span', { class: `state ${ev.status}`, title: ev.status }, ev.status === 'done' ? icon('check') : ev.status === 'error' ? icon('x') : null),
    icon('chev', 'chev')));
  if (c === 'agent' && (child || ev.meta)) {
    card.append(h('div', { class: 'agent-strip' },
      ev.meta?.model ? h('span', {}, 'Ran on ', h('b', {}, ev.meta.model)) : null,
      ev.meta?.toolUseCount != null ? h('span', {}, h('b', {}, ev.meta.toolUseCount), ' tool calls') : null,
      ev.meta?.totalTokens ? h('span', {}, h('b', {}, ev.meta.totalTokens.toLocaleString()), ' tokens') : null,
      child ? h('button', { class: 'open-agent', onclick: (e) => { e.stopPropagation(); selectAgent(child.id); } }, `Open ${agentName(child)}`, icon('arrow'))
        : h('span', {}, 'Its own transcript was not saved.')));
    $('.open-agent svg', card)?.setAttribute('style', 'width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2.2');
  }
  if (open) {
    const res = ev.result ?? (ev.status === 'running' ? 'Still running…' : '(no result)');
    const full = S.fullResult.has(key) || res.length <= 2500;
    card.append(h('div', { class: 'card-b' },
      h('div', { class: 'k' }, 'What Claude sent'), kvList(ev.input),
      h('div', { class: 'k' }, ev.status === 'error' ? 'Error returned' : 'What came back'),
      h('pre', { class: ev.status === 'error' ? 'err' : '' }, full ? res : res.slice(0, 2500) + '…'),
      full ? null : h('button', { class: 'small', onclick: () => { S.fullResult.add(key); renderSession(true); } }, `Show all ${res.length.toLocaleString()} characters`)));
  }
  return card;
}

$('#sessionSearch').addEventListener('input', () => { S.listAnimated = false; renderSessionList(); });
$('#refreshSessions').addEventListener('click', loadSessions);
setInterval(() => { if (S.view === 'activity') loadSessions(); }, 15_000);
setInterval(() => { if (S.view === 'activity' && !document.hidden && S.session?.agents.some((a) => a.stats.running)) scheduleRender(); }, 3000);

// =============================================================================
// Tools + providers (shared config)
// =============================================================================
async function loadConfig() {
  const { server, config, keys } = await studio.loadTools();
  S.server = server;
  S.config = config;
  S.saved = JSON.stringify(config);
  S.keys = Object.fromEntries(keys.map((k) => [k.name, k]));
  $('#serverInfo').replaceChildren(h('span', { class: server.registered ? 'pill' : 'pill off' }, server.registered ? 'Connected to Claude Code' : 'Not registered'), h('code', { title: server.dir }, server.dir));
  markDirty();
  renderTools();
  renderProviders();
}

let validateTimer;
function markDirty() {
  const dirty = JSON.stringify(S.config) !== S.saved;
  document.body.classList.toggle('dirty', dirty);
  clearTimeout(validateTimer);
  if (dirty) validateTimer = setTimeout(async () => {
    const errors = await studio.validateTools(S.config);
    $('#saveErrors').textContent = errors.join('\n');
    $('#saveBtn').disabled = errors.length > 0;
  }, 250);
}

$('#saveBtn').addEventListener('click', async () => {
  const res = await studio.saveTools(S.config);
  if (!res.ok) { $('#saveErrors').textContent = res.errors.join('\n'); return toast('Not saved. Fix the problems shown.', true); }
  S.saved = JSON.stringify(S.config);
  markDirty();
  renderTools();
  toast('Saved. New Claude sessions will use these tools.');
});
$('#discardBtn').addEventListener('click', () => {
  S.config = JSON.parse(S.saved);
  S.selTool = Math.min(S.selTool, S.config.tools.length - 1);
  markDirty(); renderTools(); renderProviders();
});

const tools = () => S.config.tools;
const savedTool = (name) => JSON.parse(S.saved).tools.find((t) => t.name === name);
const toolMeta = (t) => (t.kind === 'parallel' ? `Asks ${(t.members ?? []).length} tools at once` : `${S.config.providers[t.provider]?.label ?? t.provider} · ${t.model || 'no model'}`);

function renderTools() {
  $('#toolList').replaceChildren(...tools().map((t, i) => h('div', {
    class: 'tool-row' + (i === S.selTool ? ' selected' : '') + (t.enabled === false ? ' off' : ''),
    onclick: () => { S.selTool = i; S.testResult = null; S.liveSchema = null; renderTools(); },
  },
    h('div', { class: 'n' }, h('span', { class: 'dot' }), t.name || '(unnamed)'),
    h('div', { class: 'm' }, toolMeta(t)))));
  renderToolEditor();
  renderToolTest();
}

function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
}
function bindInput(obj, key, opts = {}) {
  const tag = opts.multiline ? 'textarea' : 'input';
  return h(tag, {
    value: obj[key] ?? '', rows: opts.rows, placeholder: opts.placeholder ?? '', class: opts.mono ? 'mono' : '', id: opts.id ?? null,
    oninput: (e) => { opts.onChange ? opts.onChange(e.target.value) : (obj[key] = e.target.value); markDirty(); if (opts.rerenderList) renderToolListOnly(); },
  });
}
function toggle(obj, key, title, sub) {
  return h('label', { class: 'switch' },
    h('input', { type: 'checkbox', checked: !!obj[key], onchange: (e) => { obj[key] = e.target.checked; markDirty(); renderTools(); } }),
    h('span', { class: 'knob' }), h('span', {}, h('b', {}, title), sub ? h('small', {}, sub) : null));
}
function renderToolListOnly() {
  document.querySelectorAll('#toolList .tool-row').forEach((row, i) => {
    const t = tools()[i];
    $('.n', row).lastChild.textContent = t.name || '(unnamed)';
    $('.m', row).textContent = toolMeta(t);
  });
  const head = $('.ed-head h1');
  if (head) head.textContent = tools()[S.selTool]?.name || '(unnamed)';
}

function renameTool(tool, newName) {
  const old = tool.name;
  tool.name = newName;
  for (const t of tools()) if (t.kind === 'parallel') t.members = (t.members ?? []).map((m) => (m === old ? newName : m));
}

function renderToolEditor() {
  const ed = $('#toolEditor');
  const t = tools()[S.selTool];
  if (!t) { ed.replaceChildren(h('div', { class: 'welcome' }, h('h1', {}, 'No tools yet'), h('p', {}, 'Click “New tool” to give Claude its first external model.'))); return; }
  const providers = Object.entries(S.config.providers);
  const isChat = (t.kind ?? 'chat') === 'chat';

  const kindSel = h('select', { id: 'toolKind', onchange: (e) => {
    t.kind = e.target.value;
    if (t.kind === 'parallel') t.members ??= [];
    else { t.provider ??= providers[0]?.[0]; t.model ??= ''; }
    markDirty(); renderTools();
  } }, h('option', { value: 'chat' }, 'One model'), h('option', { value: 'parallel' }, 'Several tools in parallel'));
  kindSel.value = t.kind ?? 'chat';

  const body = [
    h('div', { class: 'ed-head' }, h('h1', {}, t.name || '(unnamed)'),
      h('span', { class: t.enabled === false ? 'pill off' : 'pill' }, t.enabled === false ? 'Hidden from Claude' : 'Offered to Claude')),
    h('div', { class: 'block' }, h('h3', {}, 'Identity'),
      h('div', { class: 'grid2' },
        field('Name Claude calls it by', bindInput(t, 'name', { mono: true, rerenderList: true, id: 'toolName', onChange: (v) => renameTool(t, v) }), 'Letters, digits and underscores.'),
        field('Type', kindSel)),
      toggle(t, 'enabled', 'Offer this tool to Claude', 'Turn off to hide it without deleting it.'),
      field('Description Claude reads', bindInput(t, 'description', { multiline: true, rows: 8, id: 'toolDesc' }),
        'Claude decides when to use the tool from this text. Say what it is good at and how to phrase requests.')),
  ];

  if (isChat) {
    const provSel = h('select', { id: 'toolProvider', onchange: (e) => { t.provider = e.target.value; markDirty(); renderTools(); } },
      providers.map(([id, p]) => h('option', { value: id }, p.label)));
    provSel.value = t.provider;
    const key = S.keys[S.config.providers[t.provider]?.env_var];
    body.push(
      h('div', { class: 'block' }, h('h3', {}, 'Model'),
        h('div', { class: 'grid3' },
          field('Provider', provSel, key?.set ? `Key saved (${key.hint})` : 'No API key yet. Add one under Providers and keys.'),
          field('Model id', bindInput(t, 'model', { mono: true, rerenderList: true, id: 'toolModel' })),
          field('Backup model', bindInput(t, 'fallback_model', { mono: true, placeholder: 'none', id: 'toolFallback' }), 'Tried once if the main model is down or busy.')),
        field('Backup model for images', bindInput(t, 'image_fallback_model', { mono: true, placeholder: 'none', id: 'toolImgFallback' }), 'Used when the main model can’t read images.')),
      h('div', { class: 'block' }, h('h3', {}, 'Instructions to the model'),
        field('System prompt', bindInput(t, 'system_prompt', { multiline: true, rows: 4, placeholder: 'Leave empty for no system prompt', id: 'toolPrompt' }))),
      h('div', { class: 'block' }, h('h3', {}, 'What Claude can pass in'),
        h('p', { class: 'hint', style: 'margin-bottom:12px' }, 'A question, images and a model override are always allowed.'),
        toggle(t, 'accepts_files', 'Local files', 'Claude passes file paths. The server reads them, so their text never fills Claude’s context.'),
        toggle(t, 'accepts_code_context', 'Code or a diff', 'A code_context field for pasting the relevant code.'),
        toggle(t, 'expose_system_prompt', 'Its own system prompt', 'Let Claude replace the system prompt for a single call.'),
        h('div', { style: 'height:12px' })));
  } else {
    const chatTools = tools().filter((x) => x !== t && (x.kind ?? 'chat') === 'chat');
    body.push(h('div', { class: 'block' }, h('h3', {}, 'Ask these tools at the same time'),
      ...chatTools.map((x) => h('label', { class: 'switch' },
        h('input', { type: 'checkbox', checked: (t.members ?? []).includes(x.name), onchange: (e) => {
          t.members = e.target.checked ? [...(t.members ?? []), x.name] : t.members.filter((m) => m !== x.name);
          markDirty(); renderToolListOnly();
        } }), h('span', { class: 'knob' }), h('span', {}, h('b', { style: 'font-family:var(--mono);font-size:13px' }, x.name), h('small', {}, toolMeta(x))))),
      h('p', { class: 'hint', style: 'margin:4px 0 16px' }, 'Each one uses its own model and prompt. Files go only to tools that accept files.')));
  }

  body.push(h('div', { class: 'actions' },
    h('button', { class: 'ghost', onclick: () => {
      const copy = JSON.parse(JSON.stringify(t));
      let n = 2; while (tools().some((x) => x.name === `${t.name}_${n}`)) n++;
      copy.name = `${t.name}_${n}`;
      tools().splice(S.selTool + 1, 0, copy); S.selTool++; markDirty(); renderTools();
    } }, 'Duplicate'),
    h('button', { class: 'danger', onclick: () => {
      if (!confirm(`Delete the tool "${t.name}"? It leaves tools.json when you save.`)) return;
      tools().splice(S.selTool, 1);
      for (const p of tools()) if (p.kind === 'parallel') p.members = (p.members ?? []).filter((m) => m !== t.name);
      S.selTool = Math.max(0, S.selTool - 1); markDirty(); renderTools();
    } }, 'Delete tool')));
  enter(ed, S.selTool).replaceChildren(...body);
}

$('#addTool').addEventListener('click', () => {
  const firstProv = Object.keys(S.config.providers)[0];
  let n = 1; while (tools().some((t) => t.name === `new_tool_${n}`)) n++;
  tools().push({
    name: `new_tool_${n}`, enabled: true, kind: 'chat', provider: firstProv, model: '', fallback_model: '', image_fallback_model: '',
    system_prompt: 'You are a helpful assistant. Answer concisely.', expose_system_prompt: false, accepts_files: false, accepts_code_context: false,
    description: 'Say when Claude should use this tool and how to phrase the request.',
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

  const q = h('textarea', { id: 'testQuery', rows: 5, placeholder: 'For example: In one sentence, what are you best at?' });
  const files = takesFiles ? h('textarea', { id: 'testFiles', rows: 2, placeholder: 'C:\\path\\to\\file.py, one per line' }) : null;
  const code = isChat && t.accepts_code_context ? h('textarea', { id: 'testCode', rows: 3, placeholder: 'Optional code or diff' }) : null;
  const imgs = h('textarea', { id: 'testImages', rows: 2, placeholder: 'C:\\path\\to\\screenshot.png or a link, one per line' });
  const lines = (el) => (el?.value ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

  const run = h('button', { class: 'primary', disabled: S.testing || !saved || saved.enabled === false, onclick: async () => {
    if (!q.value.trim()) return toast('Type a question first.', true);
    const args = { query: q.value };
    if (files && lines(files).length) args.file_paths = lines(files);
    if (code && code.value.trim()) args.code_context = code.value;
    if (lines(imgs).length) args.image_paths = lines(imgs);
    S.testing = true; S.testResult = null; S.lastQuery = q.value; renderToolTest();
    S.testResult = { ...(await studio.callTool(t.name, args)), tool: t.name };
    S.testing = false; renderToolTest();
  } }, S.testing ? 'Running…' : 'Run test');
  if (S.lastQuery && !q.value) q.value = S.lastQuery;

  const r = S.testResult?.tool === t.name ? S.testResult : null;
  const live = S.liveSchema?.find((x) => x.name === t.name);
  enter(pane, `${S.selTool}|${S.testing}|${!!S.testResult}`).replaceChildren(...[
    h('div', { class: 'pane-head' }, h('h2', {}, 'Try it')),
    h('p', { class: 'hint' }, 'Starts your real server and calls the tool exactly the way Claude does.'),
    !saved ? h('div', { class: 'warnbox' }, 'Save this new tool before trying it.')
      : saved.enabled === false ? h('div', { class: 'warnbox' }, 'This tool is turned off in the saved settings.')
      : changed ? h('div', { class: 'warnbox' }, 'You have unsaved edits. The test uses the saved version.') : null,
    field('Question', q), files ? field('Files', files) : null, code ? field('Code', code) : null, field('Images', imgs),
    h('div', { style: 'display:flex;gap:8px' }, run,
      h('button', { class: 'ghost', onclick: async () => {
        const res = await studio.listServerTools();
        if (!res.ok) return toast(`The server didn't start: ${res.error}`, true);
        S.liveSchema = res.tools; renderToolTest();
      } }, 'What Claude sees')),
    S.testing ? h('div', { class: 'skeleton' }) : null,
    r ? h('div', { class: 'result-head' }, h('span', { class: `state ${r.ok ? 'done' : 'error'}` }, icon(r.ok ? 'check' : 'x')), r.ok ? 'Answer' : 'Failed', h('span', { class: 'dur' }, fmtDur(r.durationMs))) : null,
    r ? h('pre', {}, r.text || '(empty)') : null,
    r?.log ? h('details', {}, h('summary', {}, 'Server log'), h('pre', {}, r.log)) : null,
    S.liveSchema ? h('details', { open: true }, h('summary', {}, live ? 'The tool exactly as Claude receives it' : 'Not offered by the server (turned off or unsaved)'),
      live ? h('pre', {}, JSON.stringify({ name: live.name, description: live.description, inputSchema: live.inputSchema }, null, 2)) : null) : null,
  ].filter(Boolean));
}

// ---- providers & keys ---------------------------------------------------------
function renderProviders() {
  const list = $('#providerList');
  enter(list, Object.keys(S.config.providers).join()).replaceChildren(...Object.entries(S.config.providers).map(([id, p], i) => {
    const usedBy = tools().filter((t) => t.provider === id).map((t) => t.name);
    const key = S.keys[p.env_var];
    const keyInput = h('input', { type: 'password', id: `key-${id}`, placeholder: key?.set ? 'Paste a new key to replace it' : 'Paste the API key', autocomplete: 'off' });
    const idInput = h('input', { value: id, class: 'mono', id: `prov-id-${id}`, onchange: (e) => {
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
      toast(value ? `${p.label} key saved` : `${p.label} key removed`);
    };
    return h('div', { class: 'prov', style: `--i:${i}` },
      h('div', { class: 'prov-top' },
        h('div', { class: 'prov-mono' }, (p.label || id).slice(0, 1).toUpperCase()),
        h('div', {}, h('h3', {}, p.label || id), h('div', { class: 'uses' }, usedBy.length ? `Used by ${usedBy.join(', ')}` : 'Not used by any tool yet')),
        h('span', { class: key?.set ? 'pill' : 'pill off' }, key?.set ? `Key saved ${key.hint}` : p.env_var in S.keys ? 'No key' : 'Save to check key')),
      h('div', { class: 'prov-body' },
        h('div', { class: 'grid2' }, field('Name', bindInput(p, 'label', { id: `prov-label-${id}` })), field('Short id', idInput)),
        field('API address (OpenAI-compatible)', bindInput(p, 'base_url', { mono: true, id: `prov-url-${id}` })),
        field('Key variable in .env', bindInput(p, 'env_var', { mono: true, id: `prov-env-${id}` }))),
      h('div', { class: 'keyrow' }, keyInput,
        h('button', { class: 'primary small', onclick: () => keyInput.value.trim() ? saveKey(keyInput.value.trim()) : toast('Paste a key first.', true) }, 'Save key'),
        key?.set ? h('button', { class: 'small', onclick: () => confirm(`Remove ${p.env_var} from .env?`) && saveKey('') }, 'Remove key') : null,
        usedBy.length ? null : h('button', { class: 'danger small', onclick: () => { delete S.config.providers[id]; markDirty(); renderProviders(); renderTools(); } }, 'Delete provider')));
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
  const sig = `${calls.length}|${calls[0]?.ts ?? ''}|${Math.floor(Date.now() / 60_000)}`; // minute: keeps "5m ago" fresh
  if (sig === S.callsSig) return; // nothing new: leave the screen alone
  S.callsSig = sig;
  enter($('#view-calls .page'), 'calls');
  const by = {};
  for (const c of calls) {
    const b = (by[c.provider] ??= { n: 0, err: 0, ms: 0 });
    b.n++; b.ms += c.duration_ms ?? 0; if (!c.ok) b.err++;
  }
  const order = Object.entries(by).sort((a, b) => b[1].n - a[1].n);
  $('#callStats').replaceChildren(...order.map(([p, b], i) => h('div', { class: 'pstat', style: `animation-delay:${i * 50}ms` },
    h('div', { class: 'p' }, p), h('b', {}, b.n.toLocaleString()),
    h('div', { class: 's' }, `${b.n === 1 ? 'call' : 'calls'} · average ${fmtDur(b.ms / b.n)}${b.err ? ` · ${b.err} failed` : ''}`))));
  const maxMs = Math.max(1, ...calls.map((c) => c.duration_ms ?? 0));
  $('#callRows').replaceChildren(...(calls.length ? calls.map((c) => {
    const id = `${c.ts}|${c.tool}`;
    const fresh = S.callsLoaded && !S.seenCalls.has(id);
    S.seenCalls.add(id);
    const state = c.ok ? (c.used_fallback ? ['fb', 'Answered by backup'] : ['ok', 'Answered']) : ['bad', 'Failed'];
    return h('tr', { class: fresh ? 'new' : '' },
      h('td', {}, fmtAgo(new Date(c.ts).getTime()), h('div', { class: 't-sub' }, fmtTime(c.ts))),
      h('td', {}, h('code', {}, c.tool), c.caller !== c.tool ? h('div', { class: 't-sub' }, `inside ${c.caller}`) : null),
      h('td', {}, c.provider, h('div', { class: 't-sub' }, c.model)),
      h('td', {}, h('span', { class: `res ${state[0]}` }, h('i'), state[1])),
      h('td', {}, h('div', { class: 'durbar' }, h('span', { style: `width:${Math.max(3, (c.duration_ms / maxMs) * 80)}px` }), fmtDur(c.duration_ms))),
      h('td', { class: 't-sub' }, `${c.query_chars.toLocaleString()} characters${c.files ? `, ${c.files} files` : ''}${c.images ? `, ${c.images} images` : ''}`));
  }) : [h('tr', {}, h('td', { colspan: 6, class: 'empty-row' }, 'No calls yet. They appear here the moment Claude, or a test run, uses one of your tools.'))]));
  S.callsLoaded = true;
}
setInterval(() => { if (S.view === 'calls') renderCalls(); }, 3000);

// =============================================================================
// Subagent guide
// =============================================================================
const PRESETS = [
  { id: 'code-reviewer', label: 'Code reviewer', name: 'code-reviewer', model: 'inherit', tools: ['Read', 'Grep', 'Glob', 'Bash'],
    description: 'Reviews code changes for bugs, security problems and unclear code. Use it right after writing or changing code.',
    prompt: 'You are a careful senior code reviewer.\n\nWhen called:\n1. Run `git diff` to see what changed.\n2. Read the changed files and the code around them.\n3. Report problems ranked by severity: bugs first, then security, then clarity.\n\nFor each problem give the file and line, what goes wrong, and a concrete fix. If the change looks good, say so in one line. Do not edit files.' },
  { id: 'researcher', label: 'Researcher (uses your ai-team)', name: 'researcher', model: 'sonnet',
    tools: ['Read', 'Grep', 'Glob', 'WebFetch', 'mcp__ai-team__research_with_gemini', 'mcp__ai-team__fast_task_groq'],
    description: 'Answers broad questions about a codebase or topic by sending the heavy reading to Gemini through the ai-team tools. Use it for "how does X work across this repo?" questions.',
    prompt: 'You are a research assistant who saves context by delegating.\n\n- Find the relevant files with Grep and Glob, then pass their absolute paths to research_with_gemini instead of reading them yourself.\n- Use fast_task_groq for quick summaries or log parsing.\n- Check key claims against the code before reporting.\n\nReply with a short answer first, then at most 10 bullets with file:line references.' },
  { id: 'test-runner', label: 'Test runner', name: 'test-runner', model: 'haiku', tools: ['Bash', 'Read', 'Grep'],
    description: 'Runs the project’s tests, reads the failures and explains the cause. Use it after code changes or when tests fail.',
    prompt: 'You run tests and diagnose failures.\n\n1. Find the test command (package.json, pyproject, Makefile).\n2. Run it.\n3. For each failure, read the test and the code under test and explain the root cause in two sentences, with the file and line.\n\nDo not change any files. End with a one-line summary: passed, failed and skipped counts.' },
];
const TOOL_GROUPS = [
  ['Read files', ['Read', 'Grep', 'Glob']],
  ['Change files', ['Edit', 'Write']],
  ['Run commands', ['Bash']],
  ['Use the web', ['WebFetch', 'WebSearch']],
];

const G = { step: 0, done: new Set(), draft: { ...PRESETS[0], tools: [...PRESETS[0].tools], scope: 'user', projectDir: '', allTools: false }, agents: [], saved: null };

const STEPS = [
  { title: 'What a subagent is', render: stepWhat },
  { title: 'Where agent files live', render: stepWhere },
  { title: 'What goes in the file', render: stepFile },
  { title: 'Create your first agent', render: stepCreate },
  { title: 'Put it to work', render: stepUse },
  { title: 'Your subagents', render: stepMine },
];

function renderGuide() {
  $('#steps').replaceChildren(...STEPS.map((st, i) => h('li', {
    class: (i === G.step ? 'on' : '') + (G.done.has(i) ? ' done' : ''), onclick: () => goStep(i),
  }, h('span', { class: 'num' }, G.done.has(i) && i !== G.step ? icon('check') : String(i + 1)), h('span', {}, st.title))));
  $('#stepProgress').style.width = `${(G.done.size / STEPS.length) * 100}%`;
  const body = $('#stepBody');
  const st = STEPS[G.step];
  const nav = h('div', { class: 'step-nav' },
    G.step ? h('button', { class: 'ghost', onclick: () => goStep(G.step - 1) }, 'Back') : h('span'),
    G.step < STEPS.length - 1 ? h('button', { class: 'primary', onclick: () => { G.done.add(G.step); goStep(G.step + 1); } }, 'Next: ', STEPS[G.step + 1].title) : null);
  enter(body, G.step).replaceChildren(h('div', { class: 'step-inner' }, h('div', { class: 'eyebrow' }, `Step ${G.step + 1} of ${STEPS.length}`), h('h1', {}, st.title), ...[st.render()].flat(), nav));
  body.scrollTop = 0;
}
function goStep(i) { G.step = i; renderGuide(); if (i === 5) loadAgents(); }

function stepWhat() {
  return [
    h('p', { class: 'lead' }, 'A subagent is a helper Claude can hand a job to. It works in its own fresh context, with its own tools, model and instructions, and sends back one report. Your main conversation stays short and focused.'),
    flowDiagram(),
    h('div', { class: 'facts' },
      fact('Own context', 'It starts fresh, so pages of file reading never fill your main chat.'),
      fact('Own tools', 'You decide exactly what it may touch. A reviewer can read but not edit.'),
      fact('Own model', 'Run quick jobs on Haiku and hard ones on Opus.'),
      fact('Runs in parallel', 'Claude can start several at once and combine their reports.')),
  ];
}
/** Animated delegation loop: you ask, Claude hands out jobs, helpers work, reports come back, you get one answer. */
function flowDiagram() {
  const SUBS = [['code-reviewer', 'reads the diff, reports bugs'], ['researcher', 'reads 40 files via Gemini'], ['test-runner', 'runs tests, explains failures']];
  const PHASES = [
    ['ask', 'You ask for something'],
    ['delegate', 'Claude hands each helper one job'],
    ['work', 'Each works in its own fresh context'],
    ['report', 'Each sends back one short report'],
    ['answer', 'Claude combines them and answers you'],
  ];
  const NS = 'http://www.w3.org/2000/svg';
  const you = h('div', { class: 'd-you' }, h('b', {}, 'You'), h('span', {}, '“Review and test my change”'));
  const main = h('div', { class: 'd-main' }, h('b', {}, 'Main Claude'), h('span', {}, 'talks to you, plans, delegates'), h('em', { class: 'd-note' }, ''));
  const subs = SUBS.map(([n, d]) => h('div', { class: 'd-sub' }, h('div', { class: 'd-sub-top' }, h('b', {}, n), h('i', { class: 'd-state' })), h('span', {}, d)));
  const svg = s('svg', { class: 'd-wires', 'aria-hidden': 'true' });
  const steps = h('ol', { class: 'd-steps' }, ...PHASES.map(([, t]) => h('li', {}, h('span', {}), t)));
  const box = h('div', { class: 'diagram', role: 'img', 'aria-label': 'You ask Main Claude. It hands one job to each of three subagents, each sends back one report, and Claude answers you.' },
    h('div', { class: 'd-key' }, h('span', {}, h('i', { class: 'k-job' }), 'hands out a job'), h('span', {}, h('i', { class: 'k-rep' }), 'sends back a report')),
    h('div', { class: 'd-you-col' }, you), h('div', { class: 'd-main-col' }, main), h('div', { class: 'd-subs' }, ...subs), svg);
  const wrap = h('div', { class: 'diagram-wrap' }, box, steps);

  const wires = { ask: [], delegate: [], report: [], answer: [] };
  const layout = () => {
    const B = box.getBoundingClientRect();
    if (!B.width) return;
    const r = (el) => { const q = el.getBoundingClientRect(); return { l: q.left - B.left, r: q.right - B.left, t: q.top - B.top, b: q.bottom - B.top, cx: (q.left + q.right) / 2 - B.left, cy: (q.top + q.bottom) / 2 - B.top }; };
    const M = r(main), Y = r(you);
    svg.setAttribute('viewBox', `0 0 ${B.width} ${B.height}`);
    svg.replaceChildren();
    const defs = document.createElementNS(NS, 'defs');
    for (const [id, cls] of [['arJob', 'ah-job'], ['arRep', 'ah-rep']]) {
      const m = s('marker', { id, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
      m.append(s('path', { d: 'M0 0L10 5L0 10z', class: cls }));
      defs.append(m);
    }
    svg.append(defs);
    for (const k in wires) wires[k] = [];
    const wire = (kind, d, cls, marker) => {
      const p = s('path', { d, class: 'wire ' + cls, 'marker-end': `url(#${marker})` });
      const dot = s('circle', { r: 6, class: 'packet ' + cls });
      const mo = s('animateMotion', { dur: '1s', begin: 'indefinite', fill: 'freeze', path: d, calcMode: 'spline', keyTimes: '0;1', keySplines: '.4 0 .2 1' });
      dot.append(mo);
      svg.append(p, dot);
      wires[kind].push({ p, dot, mo });
    };
    // You <-> Main (vertical, two lanes)
    wire('ask', `M${Y.r + 2} ${Y.cy - 8} L${M.l - 4} ${M.cy - 8}`, 'job', 'arJob');
    wire('answer', `M${M.l - 2} ${M.cy + 8} L${Y.r + 6} ${Y.cy + 8}`, 'rep', 'arRep');
    // Main <-> each helper: the job goes out on top, the report comes back underneath, arrowhead on Main.
    subs.forEach((el, i) => {
      const S2 = r(el);
      const y1 = M.cy + (i - 1) * Math.min(30, (M.b - M.t) / 3.2), x1 = M.r, x2 = S2.l, y2 = S2.cy, mx = (x1 + x2) / 2;
      wire('delegate', `M${x1 + 2} ${y1 - 5} C${mx} ${y1 - 5} ${mx} ${y2 - 7} ${x2 - 4} ${y2 - 7}`, 'job', 'arJob');
      wire('report', `M${x2 - 2} ${y2 + 7} C${mx} ${y2 + 7} ${mx} ${y1 + 5} ${x1 + 6} ${y1 + 5}`, 'rep', 'arRep');
    });
  };
  const ro = new ResizeObserver(layout);
  ro.observe(box);

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const note = $('.d-note', main);
  const set = (phase, i) => {
    box.dataset.phase = phase;
    [...steps.children].forEach((li, n) => li.classList.toggle('on', n === i));
    note.textContent = { ask: 'reading your request…', delegate: 'splitting it into 3 jobs', work: 'waiting, context stays clean', report: 'collecting 3 reports', answer: 'one combined answer' }[phase];
    subs.forEach((el) => { $('.d-state', el).textContent = { delegate: 'job received', work: 'working…', report: 'report sent', answer: 'done' }[phase] ?? ''; });
    for (const k in wires) for (const w of wires[k]) w.p.classList.toggle('hot', k === phase);
    (wires[phase] ?? []).forEach((w, n) => setTimeout(() => { w.dot.classList.add('go'); try { w.mo.beginElement(); } catch {} }, n * 120));
    for (const k in wires) if (k !== phase) for (const w of wires[k]) w.dot.classList.remove('go');
  };
  if (still) { box.dataset.phase = 'still'; requestAnimationFrame(() => { layout(); for (const k in wires) for (const w of wires[k]) w.p.classList.add('hot'); }); return wrap; }
  (async () => {
    await new Promise((r) => requestAnimationFrame(r));
    layout();
    const DUR = [1400, 1600, 1800, 1600, 1800];
    for (let i = 0; wrap.isConnected || i === 0; i = (i + 1) % PHASES.length) {
      if (!wrap.isConnected) { await new Promise((r) => setTimeout(r, 300)); if (!wrap.isConnected) break; }
      set(PHASES[i][0], i);
      await new Promise((r) => setTimeout(r, DUR[i]));
    }
    ro.disconnect();
  })();
  return wrap;
}
const fact = (t, d) => h('div', { class: 'fact' }, h('b', {}, t), h('span', {}, d));

function stepWhere() {
  return [
    h('p', { class: 'lead' }, 'Each subagent is one Markdown file. Where you save it decides where it works.'),
    h('div', { class: 'where' },
      h('div', { class: 'where-card' }, h('div', { class: 'tagline' }, 'Every project'), h('code', {}, '~\\.claude\\agents\\'), h('p', {}, 'Saved in your user folder, so it works in every project on this PC. Good for personal helpers like a reviewer.')),
      h('div', { class: 'where-card' }, h('div', { class: 'tagline' }, 'One project'), h('code', {}, '<project>\\.claude\\agents\\'), h('p', {}, 'Saved inside the project. Commit it and your whole team gets the same agent. If both places have the same name, the project one wins.'))),
    h('div', { class: 'callout' }, 'Claude Code reads these folders when a session starts. After adding or editing an agent, start a new session to use it.'),
  ];
}

function stepFile() {
  const ex = [
    ['---', null], ['name: code-reviewer', 'A short id: lowercase letters and hyphens.'],
    ['description: Reviews code changes for bugs. Use right after writing code.', 'The most important line. Claude reads it to decide when to hand work over, so say what it does and when.'],
    ['tools: Read, Grep, Glob, Bash', 'Optional. Leave it out to allow every tool, including MCP tools like your ai-team ones.'],
    ['model: inherit', 'Optional: sonnet, opus, haiku, or inherit to match the main session.'],
    ['---', null], ['You are a careful senior code reviewer.', 'Everything after the second --- is the agent’s instructions.'], ['When called, run git diff and…', null],
  ];
  return [
    h('p', { class: 'lead' }, 'The file has a short header between two --- lines, then plain instructions. Hover or read along:'),
    h('div', { class: 'anno' }, ...ex.map(([code, note], i) => h('div', { class: 'anno-row' + (note ? ' has' : ''), style: `--d:${i}` },
      h('code', {}, code), note ? h('span', {}, note) : h('span')))),
  ];
}

function stepCreate() {
  const d = G.draft;
  const ai = (S.config?.tools ?? []).filter((t) => t.enabled !== false).map((t) => `mcp__${AI()}__${t.name}`);
  const groups = [...TOOL_GROUPS, ['Your AI tools', ai]];
  const preview = h('pre', { class: 'file-preview' });
  const errs = h('div', { class: 'errs' });
  const update = async () => {
    preview.textContent = await studio.previewAgent({ ...d, tools: d.allTools ? [] : d.tools, model: d.model });
    pathLine.textContent = d.scope === 'project' ? `${d.projectDir || '<pick a project>'}\\.claude\\agents\\${d.name || '…'}.md` : `~\\.claude\\agents\\${d.name || '…'}.md`;
  };
  const pathLine = h('code', { class: 'path' });
  const inp = (key, opts = {}) => h(opts.area ? 'textarea' : 'input', { id: `agent-${key}`, value: d[key] ?? '', rows: opts.rows, class: opts.mono ? 'mono' : '',
    oninput: (e) => { d[key] = e.target.value; update(); } });
  const modelSel = h('select', { id: 'agent-model', onchange: (e) => { d.model = e.target.value; update(); } },
    h('option', { value: 'inherit' }, 'Same as the main session'), h('option', { value: 'sonnet' }, 'Sonnet: balanced'), h('option', { value: 'opus' }, 'Opus: hardest jobs'),
    h('option', { value: 'haiku' }, 'Haiku: fast and cheap'), h('option', { value: 'inherit-default' }, 'Claude Code’s default (leave it out)'));
  modelSel.value = d.model;

  const toolPicker = h('div', { class: 'tool-picker' + (d.allTools ? ' disabled' : '') }, ...groups.filter(([, list]) => list.length).map(([label, list]) =>
    h('div', { class: 'tp-group' }, h('span', {}, label), h('div', {}, ...list.map((t) => h('button', {
      class: 'chip' + (d.tools.includes(t) ? ' on' : ''), disabled: d.allTools, 'aria-pressed': String(d.tools.includes(t)),
      onclick: () => { d.tools = d.tools.includes(t) ? d.tools.filter((x) => x !== t) : [...d.tools, t]; renderGuide(); },
    }, t.replace(/^mcp__[^_]+__/, '')))))));

  const save = async (overwrite = false) => {
    const res = await studio.saveAgent({ ...d, tools: d.allTools ? [] : d.tools }, { overwrite });
    if (res.exists && confirm(`${res.errors[0]} Replace it?`)) return save(true);
    if (!res.ok) { errs.replaceChildren(...res.errors.map((e) => h('div', {}, e))); return; }
    G.saved = res.file; G.done.add(3); toast(`Saved ${d.name}. Start a new Claude session to use it.`);
    renderGuide();
  };

  update();
  return [
    h('p', { class: 'lead' }, 'Start from a template, change anything, and save. The app writes the file in the right place for you.'),
    h('div', { class: 'presets' }, ...PRESETS.map((p) => h('button', { class: 'preset' + (d.id === p.id ? ' on' : ''), onclick: () => {
      Object.assign(d, { ...p, tools: [...p.tools] }); renderGuide();
    } }, h('b', {}, p.label), h('span', {}, p.description.split('.')[0] + '.')))),
    h('div', { class: 'creator' },
      h('div', {},
        h('div', { class: 'grid2' }, field('Name', inp('name', { mono: true }), 'Lowercase letters and hyphens.'), field('Model', modelSel)),
        field('When should Claude use it?', inp('description', { area: true, rows: 3 }), 'Claude reads this to decide when to delegate.'),
        h('label', { class: 'field' }, h('span', {}, 'Tools it may use')),
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: d.allTools, onchange: (e) => { d.allTools = e.target.checked; renderGuide(); } }),
          h('span', { class: 'knob' }), h('span', {}, h('b', {}, 'Allow every tool'), h('small', {}, 'Easiest, but a narrow list is safer and keeps it focused.'))),
        toolPicker,
        field('Instructions', inp('prompt', { area: true, rows: 9 })),
        h('div', { class: 'grid2' },
          h('label', { class: 'switch' }, h('input', { type: 'radio', name: 'scope', checked: d.scope === 'user', onchange: () => { d.scope = 'user'; renderGuide(); } }), h('span', { class: 'knob' }), h('span', {}, h('b', {}, 'Every project'), h('small', {}, 'Your user folder'))),
          h('label', { class: 'switch' }, h('input', { type: 'radio', name: 'scope', checked: d.scope === 'project', onchange: async () => {
            d.scope = 'project'; if (!d.projectDir) d.projectDir = (await studio.pickFolder()) ?? ''; renderGuide();
          } }), h('span', { class: 'knob' }), h('span', {}, h('b', {}, 'One project'), h('small', {}, d.projectDir ? d.projectDir.split(/[\\/]/).pop() : 'Pick a folder'))))),
      h('div', { class: 'preview-col' }, h('div', { class: 'pv-head' }, h('b', {}, 'The file that will be saved'), pathLine), preview, errs,
        G.saved ? h('div', { class: 'saved-note' }, icon('check'), h('span', {}, 'Saved to ', h('code', {}, G.saved))) : null,
        h('button', { class: 'primary', onclick: () => save() }, 'Save agent'))),
  ];
}

function stepUse() {
  const name = G.draft.name || 'code-reviewer';
  return [
    h('p', { class: 'lead' }, 'Start a new Claude Code session so it loads your agent. Then there are two ways to use it.'),
    h('div', { class: 'where' },
      h('div', { class: 'where-card' }, h('div', { class: 'tagline' }, 'Automatically'), h('p', {}, 'Just work as usual. When a request matches the agent’s description, Claude hands it over by itself. Adding "use proactively" to the description makes this more likely.')),
      h('div', { class: 'where-card' }, h('div', { class: 'tagline' }, 'By asking'), h('p', {}, 'Name it in your message:'), h('code', { class: 'quote' }, `Use the ${name} agent to check my last change.`))),
    h('div', { class: 'callout' }, 'To list, edit or delete agents inside Claude Code, type ', h('code', {}, '/agents'), ' in Claude Code running in a terminal.'),
    h('div', { class: 'watch' }, h('div', {}, h('b', {}, 'Watch it work'), h('p', { class: 'hint' }, 'Open Activity while Claude runs. Each subagent gets its own orange row on the timeline and its own entry in the agent tree, with every step it took.')),
      h('button', { class: 'primary', onclick: () => $('#tab-activity').click() }, 'Open Activity')),
  ];
}

async function loadAgents() {
  const dirs = [...new Set(S.sessions.map((x) => x.cwd).filter(Boolean))].slice(0, 40);
  G.agents = await studio.listAgents(dirs);
  if (G.step === 5) renderGuide();
}
function stepMine() {
  if (!G.agents.length) return [h('div', { class: 'empty-state' }, h('h3', {}, 'No subagents yet'), h('p', { class: 'hint' }, 'Create one in step 4 and it shows up here.'), h('button', { class: 'primary', onclick: () => goStep(3) }, 'Create an agent'))];
  return [h('p', { class: 'lead' }, 'Agents found in your user folder and in projects you have used Claude in recently.'),
    h('div', { class: 'agent-cards' }, ...G.agents.map((a, i) => h('div', { class: 'agent-card', style: `--i:${i}` },
      h('div', { class: 'ac-top' }, h('b', {}, a.name), h('span', { class: 'pill' + (a.scope === 'user' ? '' : ' off') }, a.scope === 'user' ? 'Every project' : (a.project || '').split(/[\\/]/).pop())),
      h('p', {}, a.description),
      h('div', { class: 'ac-meta' }, h('span', {}, a.model ? `Model: ${a.model}` : 'Default model'), h('span', {}, a.tools ? `${a.tools.split(',').length} tools` : 'All tools')),
      h('button', { class: 'small', onclick: () => studio.showInFolder(a.file) }, 'Show file'))))];
}

// =============================================================================
// About & updates
// =============================================================================
const U = { info: null, about: null, busy: false, dismissed: false };

async function checkUpdates(manual = false) {
  U.info = await studio.checkUpdate();
  const newer = U.info.ok && U.info.newer;
  $('#updDot').classList.toggle('on', newer);
  document.body.classList.toggle('has-update', newer && !U.dismissed);
  if (newer) $('#updateText').replaceChildren('Version ', h('b', {}, U.info.latest), ' is available. You have ', U.info.current, '.');
  if (manual) toast(!U.info.ok ? U.info.error : newer ? `${U.info.latest} is available` : 'You have the latest version.', !U.info.ok);
  if (S.view === 'about') renderAbout();
}
async function installUpdate() {
  if (!U.info?.newer || U.busy) return;
  U.busy = true; if (S.view === 'about') renderAbout();
  const res = await studio.installUpdate();
  U.busy = false;
  toast(res.message, !res.ok);
  if (S.view === 'about') renderAbout();
}
studio.onUpdateProgress((p) => {
  const pct = Math.round(p * 100);
  $('#updateNow').textContent = `Downloading ${pct}%`;
  $('#updateBar').style.setProperty('--dl', `${pct}%`);
  $('#updateBar').classList.add('downloading');
});
$('#updateNow').addEventListener('click', installUpdate);
$('#updateNotes').addEventListener('click', () => $('#tab-about').click());
$('#updateDismiss').addEventListener('click', () => { U.dismissed = true; document.body.classList.remove('has-update'); });

async function renderAbout() {
  U.about ??= await studio.about();
  const a = U.about, i = U.info;
  const logo = $('#logo').cloneNode(true);
  logo.removeAttribute('id'); logo.setAttribute('class', 'logo about-logo');
  const status = !i ? h('span', { class: 'hint' }, 'Checking for updates…')
    : !i.ok ? h('span', { class: 'hint' }, i.error)
    : i.newer ? h('span', {}, h('b', {}, i.latest), ' is ready to install.')
    : h('span', {}, i.latest ? 'You have the latest version.' : i.note ?? 'Up to date.');
  const repoUrl = a.repo ? `https://github.com/${a.repo}` : null;
  enter($('#aboutPage'), 'about').replaceChildren(
    h('div', { class: 'about-hero' }, logo,
      h('div', {}, h('h1', {}, 'AI Team Studio'), h('p', {}, 'Edit your ai-team MCP tools and watch how Claude uses tools and subagents.'),
        h('div', { class: 'about-meta' }, h('span', { class: 'ver' }, `Version ${a.version}`), h('span', {}, `Electron ${a.electron}`)))),
    h('div', { class: 'about-grid' },
      h('div', { class: 'upd-card' + (i?.newer ? ' new' : '') },
        h('h3', {}, 'Updates'), status,
        h('div', { class: 'upd-actions' },
          i?.newer ? h('button', { class: 'primary', disabled: U.busy, onclick: installUpdate }, U.busy ? 'Updating…' : `Update to ${i.latest}`) : null,
          h('button', { class: 'ghost', onclick: () => checkUpdates(true) }, 'Check now')),
        i?.newer && i.notes ? h('details', {}, h('summary', {}, `What's new in ${i.latest}`), md(i.notes)) : null,
        h('p', { class: 'hint' }, 'The app checks GitHub when it starts and every six hours.')),
      h('div', { class: 'links' }, h('h3', {}, 'Links'),
        ...(repoUrl ? [['Source code on GitHub', repoUrl], ['All releases', `${repoUrl}/releases`], ['Report a problem', `${repoUrl}/issues/new`]] : [])
          .map(([t, u]) => h('button', { class: 'link-row', onclick: () => studio.openUrl(u) }, h('span', {}, t), icon('arrow')))),
      window.agentDataCard?.()),
    h('div', { class: 'changelog' }, h('h2', {}, 'Changelog'), md(a.changelog.replace(/^# Changelog\s*/, ''))));
}

// Render guide/about when their tab opens.
$('#tabs').addEventListener('click', (e) => {
  const v = e.target.closest('button[data-view]')?.dataset.view;
  if (v === 'guide') renderGuide();
  if (v === 'about') renderAbout();
});
checkUpdates();
setInterval(checkUpdates, 6 * 3_600_000);

// =============================================================================
// Get started: first-run checklist
// =============================================================================
const ST = { status: null, installing: false, progress: {}, teach: true, error: null };
const goView = (v) => $(`#tab-${v}`).click();
const copyBtn = (text) => h('button', { class: 'ghost small', onclick: async () => { await navigator.clipboard.writeText(text); toast('Copied'); } }, 'Copy');
const cmdLine = (text) => h('div', { class: 'cmd' }, h('code', {}, text), copyBtn(text));
const INSTALL_STEPS = [['files', 'Copy the server files'], ['python', 'Make a Python environment'], ['packages', 'Install its packages'], ['register', 'Register it with Claude Code'], ['teach', 'Teach Claude when to use it']];

async function loadStart() {
  ST.status = await studio.setupStatus();
  const st = ST.status;
  const needed = !st.claude.ok || !st.server.ok || !st.keys.ok;
  $('#startDot').classList.toggle('on', needed);
  if (S.view === 'start') renderStart();
  return needed;
}

function startItems() {
  const st = ST.status;
  return [
    { id: 'claude', ok: st.claude.ok, title: 'Install Claude Code', why: 'This app watches Claude Code and gives it extra AI tools, so Claude Code comes first.',
      done: 'Claude Code is installed on this PC.',
      todo: () => [h('p', {}, 'Install it with the official guide, then sign in once by running ', h('code', {}, 'claude'), ' in a terminal.'),
        h('div', { class: 'row-actions' }, h('button', { class: 'primary', onclick: () => studio.openUrl('https://docs.anthropic.com/en/docs/claude-code/setup') }, 'Open the install guide', icon('arrow')))] },
    { id: 'sessions', ok: st.sessions.ok, title: 'Run your first Claude session', why: 'The Activity screen shows what Claude did in each session.',
      done: `${st.sessions.count.toLocaleString()} sessions found.`, doneAction: ['See them in Activity', () => goView('activity')],
      todo: () => [h('p', {}, 'Open a terminal in any project folder and start Claude Code:'), cmdLine('claude'), h('p', { class: 'hint' }, 'Ask it anything. The session appears in Activity within seconds.')] },
    { id: 'python', ok: st.python.ok, title: 'Install Python 3.10 or newer', why: 'The ai-team server, which gives Claude extra models, is a small Python program.',
      done: `Python ${st.python.version} is ready.`,
      todo: () => [h('p', {}, st.python.version ? `Python ${st.python.version} is too old. ` : 'Python was not found. ', 'Download it, and in the installer tick ', h('b', {}, 'Add python.exe to PATH'), '. Then click Check again.'),
        h('div', { class: 'row-actions' }, h('button', { class: 'primary', onclick: () => studio.openUrl('https://www.python.org/downloads/') }, 'Download Python', icon('arrow')))] },
    { id: 'server', ok: st.server.ok && !ST.installing, title: 'Install the ai-team server', why: 'It gives Claude five extra AI tools (Gemini, Muse, Groq, OpenRouter) for research and second opinions.',
      done: `Installed in ${st.server.dir} and registered with Claude Code.`, doneAction: ['Open Tools', () => goView('tools')],
      todo: renderServerInstall },
    { id: 'keys', ok: st.keys.ok, title: 'Add at least one API key', why: 'Each tool needs its provider’s key. Most have a free tier. Keys stay on this PC.',
      done: `${st.keys.set} of ${st.keys.total} keys added.`, doneAction: ['Manage keys', () => goView('keys')],
      todo: () => [h('p', {}, 'Get a free key from any of these, then paste it on the Providers & keys screen:'),
        h('div', { class: 'key-links' }, ...[['Gemini', 'https://aistudio.google.com/apikey'], ['Groq', 'https://console.groq.com/keys'], ['OpenRouter', 'https://openrouter.ai/keys']]
          .map(([n, u]) => h('button', { class: 'ghost', onclick: () => studio.openUrl(u) }, n, icon('arrow')))),
        h('div', { class: 'row-actions' }, h('button', { class: 'primary', disabled: !st.server.ok, onclick: () => goView('keys') }, 'Add keys'), !st.server.ok ? h('span', { class: 'hint' }, 'Install the server first.') : null)] },
    { id: 'agents', ok: st.agents.ok, title: 'Create your first subagent', optional: true, why: 'A helper with its own instructions and tools. The guide writes the file for you.',
      done: `${st.agents.count} subagent${st.agents.count === 1 ? '' : 's'} set up.`, doneAction: ['Open the guide', () => goView('guide')],
      todo: () => [h('div', { class: 'row-actions' }, h('button', { class: 'primary', onclick: () => goView('guide') }, 'Start the subagent guide'))] },
  ];
}

function renderServerInstall() {
  const st = ST.status;
  if (!ST.installing && !Object.keys(ST.progress).length) {
    return [
      h('p', {}, 'One click copies the server to ', h('code', {}, '%USERPROFILE%\\ai-team-mcp'), ', installs what it needs and registers it with Claude Code. Your existing tools and keys are never overwritten.'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ST.teach, onchange: (e) => { ST.teach = e.target.checked; } }),
        h('span', {}, 'Also teach Claude when to use these tools ', h('span', { class: 'hint' }, '(adds a short guide to %USERPROFILE%\\.claude\\CLAUDE.md)'))),
      h('div', { class: 'row-actions' }, h('button', { class: 'primary', disabled: !st.python.ok, onclick: runServerInstall }, 'Install the ai-team server'),
        !st.python.ok ? h('span', { class: 'hint' }, 'Install Python first.') : null),
    ];
  }
  return [h('ol', { class: 'install-steps' }, ...INSTALL_STEPS.map(([id, label]) => {
    const p = ST.progress[id] ?? { state: 'wait' };
    return h('li', { class: p.state }, h('span', { class: 'is-icon' }, p.state === 'ok' ? icon('check') : p.state === 'bad' ? icon('x') : null),
      h('div', {}, h('b', {}, label), p.detail ? h('small', {}, p.detail) : null));
  })), ST.error ? h('div', { class: 'row-actions' }, h('button', { class: 'primary', onclick: runServerInstall }, 'Try again')) : null];
}

async function runServerInstall() {
  ST.installing = true; ST.progress = {}; ST.error = null;
  renderStart();
  const res = await studio.installServer({ teachClaude: ST.teach });
  ST.installing = false;
  if (!res.ok) { ST.error = res.error; toast(res.error, true); renderStart(); return; }
  toast('ai-team server installed. Start a new Claude session to use it.');
  ST.progress = {};
  await loadConfig().catch(() => {});
  await loadStart();
}
studio.onSetupProgress((p) => { ST.progress[p.id] = p; if (S.view === 'start') renderStart(); });

function renderStart() {
  const page = $('#startPage');
  if (!ST.status) { page.replaceChildren(h('div', { class: 'skeleton', style: 'height:160px;border-radius:20px' })); return; }
  const items = startItems();
  const req = items.filter((i) => !i.optional);
  const done = req.filter((i) => i.ok).length;
  const firstTodo = items.find((i) => !i.ok);
  const pct = done / req.length;
  const C = 2 * Math.PI * 34;
  const ring = s('svg', { viewBox: '0 0 80 80', class: 'ring' },
    s('circle', { cx: 40, cy: 40, r: 34, class: 'ring-bg' }),
    s('circle', { cx: 40, cy: 40, r: 34, class: 'ring-fg', style: `stroke-dasharray:${C};stroke-dashoffset:${C * (1 - pct)}` }));
  enter(page, 'start').replaceChildren(
    h('div', { class: 'start-hero' },
      h('div', { class: 'ring-wrap' }, ring, h('b', {}, `${done}/${req.length}`)),
      h('div', {}, h('h1', {}, done === req.length ? 'You’re all set' : 'Get set up'),
        h('p', {}, done === req.length ? 'Everything works. Start a new Claude Code session and watch it in Activity.' : `${req.length - done} thing${req.length - done === 1 ? '' : 's'} left. Each step checks itself, so you can follow along.`)),
      h('button', { class: 'ghost', onclick: () => { ST.status = null; renderStart(); loadStart(); } }, icon('refresh'), 'Check again')),
    h('ol', { class: 'checklist' }, ...items.map((it, i) => {
      const open = it === firstTodo || (it.id === 'server' && (ST.installing || ST.error));
      return h('li', { class: 'ck' + (it.ok ? ' ok' : '') + (open ? ' open' : ''), style: `--i:${i}` },
        h('div', { class: 'ck-mark' }, it.ok ? icon('check') : h('span', {}, i + 1)),
        h('div', { class: 'ck-body' },
          h('div', { class: 'ck-head' }, h('h3', {}, it.title), it.optional ? h('span', { class: 'tag' }, 'Optional') : null),
          h('p', { class: 'ck-why' }, it.ok ? it.done : it.why),
          it.ok && it.doneAction ? h('button', { class: 'link small', onclick: it.doneAction[1] }, it.doneAction[0], icon('arrow')) : null,
          !it.ok && open ? h('div', { class: 'ck-todo' }, ...[it.todo()].flat()) : null,
          !it.ok && !open ? h('button', { class: 'link small', onclick: (e) => { e.currentTarget.closest('.ck').classList.add('open'); e.currentTarget.replaceWith(h('div', { class: 'ck-todo' }, ...[it.todo()].flat())); } }, 'Show how') : null));
    })));
}
$('#tabs').addEventListener('click', (e) => { if (e.target.closest('button[data-view]')?.dataset.view === 'start') { renderStart(); loadStart(); } });

// ---- boot --------------------------------------------------------------------
loadConfig().catch((err) => toast(`Could not load tools.json: ${err.message}`, true));
loadSessions();
moveInk();
// New users land on Get started until the essentials are in place.
loadStart().then((needed) => { if (needed && !localStorage.getItem('startSeen')) { localStorage.setItem('startSeen', '1'); goView('start'); } });

// Expose for the self-test snapshot mode in main.js.
Object.assign(window, { h, s, md, icon, toast, enter, fmtAgo, fmtTime, ST, renderStart, loadStart, goView, S, openSession, selectAgent, renderSession, goStep, G, renderAbout });
}
