// Agent: a chat that uses the user's subagents and Claude Code sessions as context.
{
const { h, md, icon, toast, fmtAgo, S } = window;
const $ = (q, r = document) => r.querySelector(q);
const api = studio.agent;

const A = {
  consent: null, docs: null, providers: [], chats: [], subagents: [],
  chat: null,          // the open chat, or a draft { draft: true, ... } before the first message
  stream: null,        // { chatId, text, tools: [], status }
  models: {},          // provider id -> list
  query: '',
  loaded: false,
};
const SIZES = [['small', 'Small', 'Recent part of each session. Best for Groq’s free tier.'], ['medium', 'Medium', 'A good balance for most models.'], ['large', 'Large', 'As much as fits. Best for Gemini.']];
const SUGGEST = [
  ['Summarize this session', 'Summarize what Claude did in the attached session: goal, main steps, and where it ended up.'],
  ['What went wrong?', 'Find the errors and failed tool calls in the attached session. For each, explain the cause and what fixed it, or what still needs fixing.'],
  ['Review the code changes', 'Review the code changes made in the attached session. Read the changed files and list real problems, most serious first, with file:line.'],
  ['What should I do next?', 'Based on the attached session, what are the most useful next steps? Keep it to five, most valuable first.'],
];

// ---- loading ------------------------------------------------------------------
async function load() {
  [A.consent, A.providers, A.chats] = await Promise.all([api.consent(), api.providers(), api.chats()]);
  A.subagents = await api.subagents(projectDirs());
  A.loaded = true;
}
const projectDirs = () => [...new Set(S.sessions.map((x) => x.cwd).filter(Boolean))].slice(0, 40);
const usable = () => A.providers.filter((p) => p.hasKey);

function draft(extra = {}) {
  const p = usable().find((x) => x.id === 'gemini') ?? usable()[0];
  const last = A.chat && !A.chat.draft ? A.chat : null;
  return {
    draft: true, id: null, title: 'New chat', messages: [],
    provider: last?.provider ?? p?.id ?? null,
    model: last?.model ?? p?.defaultModel ?? '',
    contextSize: last?.contextSize ?? ({ groq: 'small', gemini: 'large' })[p?.id] ?? 'medium',
    agent: null, sessions: [], ...extra,
  };
}
const sessionRef = (file) => { const x = S.sessions.find((y) => y.file === file); return x ? { file: x.file, title: x.title || 'Untitled session', cwd: x.cwd } : null; };

async function open(view) {
  if (!A.loaded) await load();
  if (!A.chat) A.chat = draft();
  render();
}
async function openChat(id) {
  A.chat = await api.chat(id);
  render();
  scrollDown(true);
}
async function newChat(extra) {
  A.chat = draft(extra);
  render();
  $('#composerInput')?.focus();
}
window.askAgentAbout = async (file) => {
  if (!A.loaded) await load();
  const ref = sessionRef(file);
  A.chat = draft({ sessions: ref ? [ref] : [] });
  window.goView('agent');
};

/** Persist a settings change: drafts keep it locally, saved chats on disk. */
async function patch(p) {
  Object.assign(A.chat, p);
  if (!A.chat.draft) A.chat = await api.update(A.chat.id, p);
  render();
}

// ---- rendering ------------------------------------------------------------------
function render() {
  renderRail();
  const main = $('#chatMain');
  if (!A.consent?.accepted) { main.replaceChildren(consentGate()); return; }
  if (!usable().length) { main.replaceChildren(noKeys()); return; }
  main.replaceChildren(header(), thread(), composer());
  autosize($('#composerInput'));
  updateMeter();
}

function renderRail() {
  const q = A.query.toLowerCase();
  const items = A.chats.filter((c) => !q || c.title.toLowerCase().includes(q));
  const list = h('div', { class: 'chat-list' });
  let day = '';
  for (const c of items) {
    const d = dayLabel(c.updated);
    if (d !== day) { day = d; list.append(h('div', { class: 'group-label' }, d)); }
    list.append(h('div', { class: 'chat-item' + (A.chat?.id === c.id ? ' selected' : ''), onclick: () => openChat(c.id), title: c.title },
      h('div', { class: 't' }, c.title || 'New chat'),
      h('div', { class: 'm' }, c.agent ? h('span', { class: 'mini-agent' }, icon('agent'), c.agent) : h('span', {}, 'Assistant'), h('span', {}, fmtAgo(new Date(c.updated).getTime()))),
      h('button', { class: 'icon-btn del', title: 'Delete chat', onclick: (e) => { e.stopPropagation(); removeChat(c.id); } }, icon('x'))));
  }
  if (!items.length) list.append(h('p', { class: 'hint rail-empty' }, q ? 'No chats match.' : 'Your chats appear here. They are saved only on this PC.'));
  $('#chatRail').replaceChildren(
    h('button', { class: 'primary new-chat', onclick: () => newChat(), disabled: !A.consent?.accepted }, icon('plus'), 'New chat'),
    h('label', { class: 'rail-search' }, icon('search'), h('input', { placeholder: 'Search chats', value: A.query, oninput: (e) => { A.query = e.target.value; renderRail(); $('.rail-search input').focus(); } })),
    list);
}
function dayLabel(iso) {
  const d = new Date(iso), now = new Date();
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'This week' : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
async function removeChat(id) {
  await api.remove(id);
  A.chats = await api.chats();
  if (A.chat?.id === id) A.chat = draft();
  render();
  toast('Chat deleted');
}

// -- header: who you're talking to, and with which model
function persona() {
  const sa = A.chat.agent && A.subagents.find((x) => x.name === A.chat.agent.name);
  return sa ? { name: sa.name, desc: sa.description, scope: sa.scope } : { name: 'Assistant', desc: 'General help with your Claude Code work.', scope: null };
}
const avatar = (name, big) => h('span', { class: 'avatar' + (big ? ' big' : '') + (name === 'Assistant' ? ' house' : '') }, name === 'Assistant' ? icon('spark') : name.slice(0, 2).toUpperCase());

function header() {
  const p = persona();
  const prov = A.providers.find((x) => x.id === A.chat.provider);
  return h('div', { class: 'chat-head' },
    h('button', { class: 'persona-btn', onclick: (e) => personaMenu(e.currentTarget), title: 'Choose who you talk to' },
      avatar(p.name), h('span', { class: 'pn' }, h('b', {}, p.name), h('small', {}, p.desc || 'Subagent')), icon('chev', 'chev-d')),
    h('div', { class: 'head-right' },
      h('button', { class: 'pill-btn', onclick: (e) => modelMenu(e.currentTarget), title: 'Choose the AI model' },
        h('span', { class: 'dot ' + (prov?.hasKey ? 'ok' : 'off') }), h('span', { class: 'pv' }, prov?.label ?? 'Pick a model'), h('span', { class: 'mdl' }, A.chat.model || '…'), icon('chev', 'chev-d')),
      h('button', { class: 'pill-btn', onclick: (e) => sizeMenu(e.currentTarget), title: 'How much of each session the Agent sees' },
        icon('list'), `Context: ${SIZES.find((x) => x[0] === A.chat.contextSize)?.[1] ?? 'Medium'}`, icon('chev', 'chev-d'))));
}

// -- thread
function thread() {
  const box = h('div', { class: 'thread', id: 'thread' });
  const inner = h('div', { class: 'thread-inner' });
  box.append(inner);
  const msgs = A.chat.messages;
  if (!msgs.length && !streamingHere()) { inner.append(welcome()); return box; }
  msgs.forEach((m, i) => inner.append(m.role === 'user' ? userMsg(m) : botMsg(m, i === msgs.length - 1)));
  if (streamingHere()) inner.append(liveMsg());
  return box;
}
const streamingHere = () => A.stream && A.chat && A.stream.chatId === A.chat.id;

function welcome() {
  const p = persona();
  return h('div', { class: 'welcome-chat' },
    h('div', { class: 'wc-mark' }, avatar(p.name, true)),
    h('h1', {}, p.name === 'Assistant' ? 'Ask about your Claude work' : `Chat with ${p.name}`),
    h('p', { class: 'lead' }, A.chat.sessions.length
      ? `It can read ${A.chat.sessions.length === 1 ? 'the attached session' : `the ${A.chat.sessions.length} attached sessions`} and the files in ${A.chat.sessions.length === 1 ? 'its project folder' : 'their project folders'}. It can’t change anything.`
      : 'Attach a Claude Code session so it knows what you’ve been working on. It reads, it never changes your files.'),
    h('div', { class: 'wc-section' }, h('div', { class: 'wc-label' }, 'Talk to'),
      h('div', { class: 'persona-cards' },
        personaCard(null),
        ...A.subagents.slice(0, 7).map((sa) => personaCard(sa)),
        A.subagents.length ? null : h('button', { class: 'persona-card ghosty', onclick: () => window.goView('guide') }, h('b', {}, icon('plus'), 'Create a subagent'), h('span', {}, 'Your subagents appear here as specialists to chat with.')))),
    A.chat.sessions.length ? null : h('div', { class: 'wc-section' }, h('div', { class: 'wc-label' }, 'Recent sessions'),
      h('div', { class: 'recent-sessions' }, ...recentSessions(4).map((x) => h('button', { class: 'recent-s', onclick: () => attach(x.file) },
        h('span', { class: 'rs-t' }, x.title || 'Untitled session'), h('span', { class: 'rs-m' }, fmtAgo(x.mtime), ' · ', (x.cwd || '').split(/[\\/]/).pop()), h('span', { class: 'rs-plus' }, icon('plus')))))),
    h('div', { class: 'wc-section' }, h('div', { class: 'wc-label' }, 'Try'),
      h('div', { class: 'suggest' }, ...SUGGEST.map(([t, q]) => h('button', { class: 'chip', onclick: () => send(q) }, t)))));
}
function personaCard(sa) {
  const on = sa ? A.chat.agent?.name === sa.name : !A.chat.agent;
  return h('button', { class: 'persona-card' + (on ? ' on' : ''), onclick: () => patch({ agent: sa ? { name: sa.name, scope: sa.scope } : null }) },
    h('span', { class: 'pc-top' }, avatar(sa?.name ?? 'Assistant'), on ? h('span', { class: 'pc-check' }, icon('check')) : null),
    h('b', {}, sa?.name ?? 'Assistant'),
    h('span', {}, sa ? (sa.description || 'Your subagent') : 'General help with your Claude Code work.'),
    sa ? h('em', { class: 'tag' }, sa.scope === 'project' ? 'Project' : 'All projects') : null);
}
const recentSessions = (n) => {
  const seen = new Set();
  return S.sessions.filter((x) => { const k = `${x.title}|${x.cwd}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, n);
};

function userMsg(m) {
  return h('div', { class: 'cm user' }, h('div', { class: 'bubble' }, m.content));
}
function botMsg(m, isLast) {
  const p = persona();
  const body = h('div', { class: 'cm-body' });
  if (m.tools?.length) body.append(toolList(m.tools));
  if (m.note) body.append(h('div', { class: 'cm-note' }, icon('refresh'), m.note));
  if (m.content) body.append(h('div', { class: 'md' }, md(m.content)));
  if (m.error) body.append(h('div', { class: 'cm-error' }, icon('x'), h('div', {}, h('b', {}, 'That didn’t work'), h('span', {}, m.error)),
    isLast ? h('button', { class: 'ghost small', onclick: () => retry() }, 'Try again') : null));
  body.append(h('div', { class: 'cm-meta' },
    m.provider ? h('span', {}, `${m.provider} · ${m.model}`) : null,
    m.ms ? h('span', {}, `${(m.ms / 1000).toFixed(1)}s`) : null,
    m.hidden ? h('span', { title: 'Text that looked like keys or passwords was replaced before sending' }, icon('check'), `${m.hidden} secret${m.hidden === 1 ? '' : 's'} hidden`) : null,
    m.content ? h('button', { class: 'meta-btn', onclick: (e) => { navigator.clipboard.writeText(m.content); flash(e.currentTarget, 'Copied'); } }, 'Copy') : null));
  return h('div', { class: 'cm bot' }, avatar(p.name), body);
}
function toolList(tools) {
  return h('div', { class: 'tool-trail' }, ...tools.map((t) => h('span', { class: 'tt ' + (t.state ?? (t.ok ? 'ok' : 'bad')) },
    h('i', {}, (t.state ?? (t.ok ? 'ok' : 'bad')) === 'ok' ? icon('check') : (t.state ?? (t.ok ? 'ok' : 'bad')) === 'bad' ? icon('x') : null), t.label)));
}
function liveMsg() {
  const p = persona();
  const st = A.stream;
  const body = h('div', { class: 'cm-body', id: 'liveBody' });
  fillLive(body, st);
  return h('div', { class: 'cm bot live' }, avatar(p.name), body);
}
function fillLive(body, st) {
  const kids = [];
  if (st.tools.length) kids.push(toolList(st.tools));
  if (st.status) kids.push(h('div', { class: 'cm-status' }, h('span', { class: 'spin' }), st.status));
  if (st.text) kids.push(h('div', { class: 'md' }, md(st.text), h('span', { class: 'caret' })));
  else if (!st.status) kids.push(h('div', { class: 'thinking' }, h('i'), h('i'), h('i'), h('span', {}, st.tools.length ? 'Reading…' : 'Thinking…')));
  body.replaceChildren(...kids);
}

// -- composer
function composer() {
  const busy = !!A.stream;
  const ta = h('textarea', {
    id: 'composerInput', rows: 1, placeholder: A.chat.sessions.length ? 'Ask about the attached session…' : 'Ask anything, or attach a session first…',
    oninput: (e) => autosize(e.target),
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) send(e.target.value); } },
  });
  ta.value = A.chat._typed ?? '';
  ta.addEventListener('input', () => { A.chat._typed = ta.value; });
  const prov = A.providers.find((x) => x.id === A.chat.provider);
  return h('div', { class: 'composer-wrap' }, h('div', { class: 'composer' + (busy ? ' busy' : '') },
    h('div', { class: 'ctx-row' },
      ...A.chat.sessions.map((x) => h('span', { class: 'ctx-chip', title: x.cwd || '' }, icon('file'), h('span', {}, x.title),
        h('button', { class: 'x', title: 'Remove', onclick: () => patch({ sessions: A.chat.sessions.filter((y) => y.file !== x.file) }) }, icon('x')))),
      h('button', { class: 'ctx-add', onclick: (e) => sessionMenu(e.currentTarget) }, icon('plus'), A.chat.sessions.length ? 'Add session' : 'Attach a Claude Code session'),
      h('span', { class: 'ctx-meter', id: 'ctxMeter' })),
    ta,
    h('div', { class: 'comp-foot' },
      h('span', { class: 'hint' }, icon('check'), `Read-only · Sent to ${prov?.label ?? 'your provider'} with your key · Secrets hidden first`),
      busy ? h('button', { class: 'send stop', title: 'Stop', onclick: () => api.stop(A.stream.chatId) }, h('span', { class: 'sq' }))
        : h('button', { class: 'send', title: 'Send (Enter)', onclick: () => send($('#composerInput').value) }, icon('arrow')))));
}
function autosize(ta) { if (!ta) return; ta.style.height = 'auto'; ta.style.height = `${Math.min(220, ta.scrollHeight)}px`; }
let meterT;
function updateMeter() {
  clearTimeout(meterT);
  meterT = setTimeout(async () => {
    const m = $('#ctxMeter');
    if (!m || !A.chat) return;
    if (!A.chat.sessions.length) { m.textContent = ''; return; }
    const p = await api.preview(A.chat.sessions.map((x) => x.file), A.chat.contextSize);
    m.textContent = `≈ ${p.tokens >= 1000 ? `${Math.round(p.tokens / 1000)}k` : p.tokens} tokens of context`;
  }, 150);
}

// ---- menus ----------------------------------------------------------------------
let menuEl = null;
function closeMenu() { menuEl?.remove(); menuEl = null; }
function popover(anchor, content, cls = '') {
  closeMenu();
  const r = anchor.getBoundingClientRect();
  menuEl = h('div', { class: 'pop ' + cls, role: 'dialog' }, content);
  document.body.append(menuEl);
  const w = menuEl.offsetWidth, hgt = menuEl.offsetHeight;
  let left = Math.min(r.left, innerWidth - w - 12), top = r.bottom + 8;
  if (top + hgt > innerHeight - 12) top = Math.max(12, r.top - hgt - 8);
  menuEl.style.left = `${Math.max(12, left)}px`; menuEl.style.top = `${top}px`;
  setTimeout(() => menuEl?.querySelector('input')?.focus(), 30);
}
addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target) && !e.target.closest('.pill-btn,.persona-btn,.ctx-add')) closeMenu(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

function personaMenu(anchor) {
  const row = (sa) => h('button', { class: 'menu-row' + ((sa ? A.chat.agent?.name === sa.name : !A.chat.agent) ? ' on' : ''), onclick: () => { closeMenu(); patch({ agent: sa ? { name: sa.name, scope: sa.scope } : null }); } },
    avatar(sa?.name ?? 'Assistant'), h('span', { class: 'mr-t' }, h('b', {}, sa?.name ?? 'Assistant'), h('small', {}, sa ? sa.description : 'General help with your Claude Code work.')));
  popover(anchor, h('div', { class: 'menu' },
    h('div', { class: 'menu-label' }, 'Talk to'), row(null), ...A.subagents.map(row),
    h('button', { class: 'menu-row foot', onclick: () => { closeMenu(); window.goView('guide'); } }, icon('plus'), 'Create a subagent')), 'w360');
}

async function modelMenu(anchor) {
  let tab = A.chat.provider ?? usable()[0]?.id;
  let filter = '';
  const box = h('div', { class: 'menu models' });
  const draw = async () => {
    const p = A.providers.find((x) => x.id === tab);
    const tabs = h('div', { class: 'seg' }, ...A.providers.map((x) => h('button', { class: (x.id === tab ? 'on' : '') + (x.hasKey ? '' : ' nokey'), title: x.hasKey ? '' : 'Add a key on Providers & keys', onclick: () => { if (!x.hasKey) return; tab = x.id; filter = ''; draw(); } }, x.label)));
    const list = h('div', { class: 'model-list' });
    box.replaceChildren(tabs, h('label', { class: 'rail-search' }, icon('search'), h('input', { placeholder: 'Filter models', value: filter, oninput: (e) => { filter = e.target.value; fill(); } })), list);
    const fill = () => {
      const all = A.models[tab]?.list ?? [];
      const rec = [p.defaultModel, p.fallbackModel].filter(Boolean);
      const names = [...new Set([...rec, ...all])].filter((m) => !filter || m.toLowerCase().includes(filter.toLowerCase()));
      list.replaceChildren(...names.slice(0, 120).map((m) => h('button', { class: 'menu-row model' + (A.chat.provider === tab && A.chat.model === m ? ' on' : ''), onclick: () => { closeMenu(); patch({ provider: tab, model: m, contextSize: ({ groq: 'small', gemini: 'large' })[tab] ?? A.chat.contextSize }); } },
        h('code', {}, m), m === p.defaultModel ? h('em', { class: 'tag' }, 'Your tool’s model') : m === p.fallbackModel ? h('em', { class: 'tag' }, 'Backup') : null)),
        A.models[tab]?.error ? h('p', { class: 'hint pad' }, A.models[tab].error) : null,
        !A.models[tab] ? h('p', { class: 'hint pad' }, h('span', { class: 'spin' }), ' Loading models…') : null);
    };
    fill();
    if (!A.models[tab]) {
      const r = await api.models(tab);
      A.models[tab] = r.ok ? { list: r.models } : { list: [], error: r.error };
      if (menuEl?.contains(box)) fill();
    }
  };
  popover(anchor, box, 'w420');
  draw();
}

function sizeMenu(anchor) {
  popover(anchor, h('div', { class: 'menu' }, h('div', { class: 'menu-label' }, 'How much of each session to send'),
    ...SIZES.map(([id, label, hint]) => h('button', { class: 'menu-row' + (A.chat.contextSize === id ? ' on' : ''), onclick: () => { closeMenu(); patch({ contextSize: id }); } },
      h('span', { class: 'mr-t' }, h('b', {}, label), h('small', {}, hint))))), 'w320');
}

function sessionMenu(anchor) {
  let q = '';
  const list = h('div', { class: 'model-list' });
  const fill = () => {
    const have = new Set(A.chat.sessions.map((x) => x.file));
    const rows = S.sessions.filter((x) => !have.has(x.file) && (!q || `${x.title} ${x.cwd}`.toLowerCase().includes(q.toLowerCase()))).slice(0, 60);
    list.replaceChildren(...rows.map((x) => h('button', { class: 'menu-row', onclick: () => { closeMenu(); attach(x.file); } },
      h('span', { class: 'mr-t' }, h('b', {}, x.title || 'Untitled session'), h('small', {}, `${fmtAgo(x.mtime)} · ${(x.cwd || '').split(/[\\/]/).pop()}`)))),
      rows.length ? null : h('p', { class: 'hint pad' }, 'No sessions match.'));
  };
  popover(anchor, h('div', { class: 'menu' }, h('label', { class: 'rail-search' }, icon('search'), h('input', { placeholder: 'Search sessions', oninput: (e) => { q = e.target.value; fill(); } })), list), 'w420');
  fill();
}
function attach(file) {
  const ref = sessionRef(file);
  if (!ref || A.chat.sessions.some((x) => x.file === file)) return;
  if (A.chat.sessions.length >= 4) { toast('Up to 4 sessions per chat', true); return; }
  patch({ sessions: [...A.chat.sessions, ref] });
}

// ---- sending ---------------------------------------------------------------------
async function send(text) {
  text = String(text ?? '').trim();
  if (!text || A.stream) return;
  if (!A.chat.provider || !A.chat.model) { toast('Pick a model first', true); return; }
  if (A.chat.draft) {
    const { provider, model, agent, sessions, contextSize } = A.chat;
    const created = await api.newChat({ provider, model, agent, sessions });
    A.chat = await api.update(created.id, { contextSize });
  }
  A.chat._typed = '';
  A.chat.messages.push({ role: 'user', content: text, ts: new Date().toISOString() });
  A.stream = { chatId: A.chat.id, text: '', tools: [], status: '' };
  render();
  scrollDown(true);
  const id = A.chat.id;
  const res = await api.send(id, text);
  if (!res.ok && A.stream?.chatId === id) { A.stream = null; toast(res.error, true); }
}
async function retry() {
  const lastUser = [...A.chat.messages].reverse().find((m) => m.role === 'user');
  if (lastUser) send(lastUser.content);
}

let raf = 0;
api.onEvent(async (ev) => {
  const st = A.stream;
  if (!st || st.chatId !== ev.chatId) return;
  if (ev.type === 'delta') { st.text += ev.text; st.status = ''; }
  else if (ev.type === 'status') st.status = ev.text;
  else if (ev.type === 'tool') {
    const t = st.tools.find((x) => x.id === ev.id);
    if (t) Object.assign(t, ev); else st.tools.push({ id: ev.id, label: ev.label, state: ev.state });
  } else if (ev.type === 'done' || ev.type === 'error') {
    A.stream = null;
    if (A.chat?.id === ev.chatId) A.chat = await api.chat(ev.chatId);
    A.chats = await api.chats();
    if (S.view === 'agent') { render(); scrollDown(); }
    return;
  }
  if (S.view !== 'agent' || raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const body = $('#liveBody');
    if (body && A.stream) { const stick = atBottom(); fillLive(body, A.stream); if (stick) scrollDown(); }
  });
});
const atBottom = () => { const t = $('#thread'); return !t || t.scrollHeight - t.scrollTop - t.clientHeight < 120; };
function scrollDown(force) { const t = $('#thread'); if (t && (force || atBottom())) t.scrollTop = t.scrollHeight; }
function flash(btn, text) { const old = btn.textContent; btn.textContent = text; setTimeout(() => { btn.textContent = old; }, 1200); }

// ---- consent & docs ------------------------------------------------------------------
function consentGate() {
  const ok = { terms: false, privacy: false };
  const btn = h('button', { class: 'primary', disabled: true, onclick: async () => { A.consent = await api.setConsent(true); toast('Thanks. The Agent is ready.'); A.chat = draft(); render(); } }, 'Agree and continue');
  const sync = () => { btn.disabled = !(ok.terms && ok.privacy); };
  const box = (key, label, doc) => h('label', { class: 'opt-row' },
    h('input', { type: 'checkbox', onchange: (e) => { ok[key] = e.target.checked; sync(); } }), h('span', { class: 'box' }, icon('check')),
    h('span', {}, label, ' ', h('button', { class: 'link', onclick: (e) => { e.preventDefault(); showDoc(doc); } }, doc === 'terms' ? 'Terms of Use' : 'Privacy Policy')));
  return h('div', { class: 'gate' }, h('div', { class: 'gate-card' },
    h('div', { class: 'gate-icon' }, icon('spark')),
    h('h1', {}, 'Before you use the Agent'),
    h('p', { class: 'lead' }, 'The Agent sends your messages, and the Claude Code sessions you attach, to the AI provider you choose. Here’s exactly how that works.'),
    h('ul', { class: 'gate-points' },
      point('globe', 'Sent to the provider you pick', 'Google (Gemini), Groq, OpenRouter or Meta, using your own API key. Their privacy policy then applies.'),
      point('file', 'You choose the context', 'Only the sessions you attach, and files the Agent reads from their project folders. Text that looks like a key or password is hidden first.'),
      point('check', 'Read-only, and local', 'It can’t edit files or run commands. Chats are saved only on this PC, and you can delete them any time.')),
    h('div', { class: 'gate-boxes' }, box('terms', 'I agree to the', 'terms'), box('privacy', 'I have read the', 'privacy')),
    h('div', { class: 'gate-actions' }, h('button', { class: 'ghost', onclick: () => window.goView('activity') }, 'Not now'), btn),
    h('p', { class: 'hint' }, `Made by jjtjtyt6644 · Version ${A.consent?.version ?? ''} of the terms`)));
}
const point = (ic, t, d) => h('li', {}, h('span', { class: 'gp-i' }, icon(ic)), h('div', {}, h('b', {}, t), h('span', {}, d)));

async function showDoc(which) {
  A.docs ??= await api.docs();
  let cur = which;
  const body = h('div', { class: 'doc-body md' });
  const tabs = h('div', { class: 'seg' });
  const draw = () => {
    tabs.replaceChildren(...[['terms', 'Terms of Use'], ['privacy', 'Privacy Policy']].map(([k, l]) => h('button', { class: k === cur ? 'on' : '', onclick: () => { cur = k; draw(); } }, l)));
    body.replaceChildren(md(A.docs[cur]));
    body.scrollTop = 0;
  };
  const modal = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === modal) modal.remove(); } },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'modal-head' }, tabs, h('button', { class: 'icon-btn', title: 'Close', onclick: () => modal.remove() }, icon('x'))), body));
  // Links inside the documents open in the browser; the in-page #privacy link switches tabs.
  body.addEventListener('click', (e) => {
    const a = e.target.closest('a'); if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') ?? '';
    if (href === '#privacy') { cur = 'privacy'; draw(); } else if (/^https:\/\//.test(href)) studio.openUrl(href);
  });
  document.body.append(modal);
  addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { modal.remove(); removeEventListener('keydown', esc); } });
  draw();
}
window.showAgentDoc = showDoc;

function noKeys() {
  return h('div', { class: 'gate' }, h('div', { class: 'gate-card' },
    h('div', { class: 'gate-icon' }, icon('plug')),
    h('h1', {}, 'Add an API key first'),
    h('p', { class: 'lead' }, 'The Agent uses the same providers as your ai-team tools. Add a key for Gemini, Groq, OpenRouter or Meta, and come back.'),
    h('div', { class: 'gate-actions' }, h('button', { class: 'ghost', onclick: () => window.goView('start') }, 'Get started'), h('button', { class: 'primary', onclick: () => window.goView('keys') }, 'Add a key'))));
}

// ---- About: agent data ------------------------------------------------------------
window.agentDataCard = () => {
  const card = h('div', { class: 'upd-card agent-data' }, h('h3', {}, 'Agent data'));
  (async () => {
    const c = await api.consent();
    const chats = await api.chats();
    card.append(
      h('p', {}, c.accepted ? `You agreed to the Terms and Privacy Policy on ${new Date(c.at).toLocaleDateString()}. ${chats.length} chat${chats.length === 1 ? '' : 's'} saved on this PC.` : 'You haven’t agreed to the Agent’s terms, so it is off.'),
      h('div', { class: 'upd-actions' },
        h('button', { class: 'ghost', onclick: () => showDoc('terms') }, 'Terms of Use'),
        h('button', { class: 'ghost', onclick: () => showDoc('privacy') }, 'Privacy Policy'),
        chats.length ? h('button', { class: 'ghost danger', onclick: async () => { if (!confirm(`Delete all ${chats.length} chats? This can't be undone.`)) return; await api.removeAll(); A.chats = []; A.chat = null; toast('All chats deleted'); window.renderAbout(); } }, 'Delete all chats') : null,
        c.accepted ? h('button', { class: 'ghost danger', onclick: async () => { A.consent = await api.setConsent(false); toast('Agreement withdrawn. The Agent is off.'); window.renderAbout(); } }, 'Withdraw agreement') : null));
  })();
  return card;
};

// Open when the tab is chosen; refresh session-based bits.
$('#tabs').addEventListener('click', (e) => { if (e.target.closest('button[data-view]')?.dataset.view === 'agent') open(); });
Object.assign(window, { A, agentOpen: open, agentSend: send, agentRender: () => render() });
}
