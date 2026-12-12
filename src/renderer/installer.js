// Install / update / uninstall screens. Same look as the app: black and white with a mint accent.
{
const $ = (q) => document.querySelector(q);
const SVGNS = 'http://www.w3.org/2000/svg';
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
const PATHS = { check: 'M5 12.5l4.5 4.5L19 7', x: 'M6 6l12 12M18 6L6 18', eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z', agent: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', arrow: 'M5 12h14M13 6l6 6-6 6', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13' };
const icon = (n) => { const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', PATHS[n]); s.append(p); return s; };

const STEPS = {
  install: [['close', 'Check nothing is in the way'], ['copy', 'Copy the app'], ['shortcuts', 'Add shortcuts'], ['register', 'Add to Apps & features']],
  uninstall: [['close', 'Close the app'], ['shortcuts', 'Remove shortcuts'], ['register', 'Remove from Apps & features'], ['data', 'Settings and server'], ['files', 'Remove program files']],
};
const TRACK = { install: ['Welcome', 'Installing', 'Ready'], update: ['Download', 'Updating', 'Ready'], uninstall: ['Confirm', 'Removing', 'Done'] };

const I = { info: null, screen: 'welcome', progress: {}, pct: 0, file: '', error: null, opts: { desktop: true, startMenu: true, launch: true, removeData: true, removeServer: false } };

function track() {
  const names = TRACK[I.info.mode];
  const at = { welcome: 0, progress: 1, done: 2, error: 1 }[I.screen];
  $('#track').replaceChildren(...names.map((n, i) => h('li', { class: i < at ? 'done' : i === at ? 'on' : '' }, h('i'), n)));
}

function render() {
  track();
  const body = $('#body');
  const view = { welcome, progress, done, error }[I.screen]();
  view.classList.add('screen');
  if (body.dataset.screen !== I.screen) { body.dataset.screen = I.screen; body.replaceChildren(view); } else body.replaceChildren(view);
  document.body.dataset.screen = I.screen;
}

function welcome() {
  const i = I.info;
  if (i.mode === 'uninstall') {
    return h('div', { class: 'scr' },
      h('h1', {}, 'Remove AI Team Studio?'),
      h('p', { class: 'lead' }, 'This removes the app, its shortcuts and its Apps & features entry. Your Claude Code sessions are never touched.'),
      h('div', { class: 'opts' },
        opt('removeData', 'Delete the app’s own settings', 'Window size and cached data.'),
        opt('removeServer', 'Also remove the ai-team server', 'Deletes %USERPROFILE%\\ai-team-mcp, including your API keys, and unregisters it from Claude Code.', true)),
      h('div', { class: 'actions' },
        h('button', { class: 'ghost', onclick: () => setup.close() }, 'Keep it'),
        h('button', { class: 'primary danger-fill', onclick: () => go() }, icon('trash'), 'Remove')));
  }
  const same = i.installed.version === i.version && i.installed.exists;
  const older = i.installed.version && i.installed.exists && !same;
  return h('div', { class: 'scr' },
    h('div', { class: 'eyebrow' }, same ? 'Already installed' : older ? `Update from ${i.installed.version}` : `Version ${i.version}`),
    h('h1', {}, same ? 'You already have this version' : older ? `Update to ${i.version}` : 'Watch Claude think. Tune its tools.'),
    h('ul', { class: 'feats' },
      feat('eye', 'See every step', 'Each prompt, tool call and subagent on one live timeline.'),
      feat('wrench', 'Edit your AI tools', 'Models, prompts and keys for the ai-team MCP server.'),
      feat('agent', 'Set up subagents', 'A guided creator writes the agent files for you.')),
    same ? null : h('div', { class: 'opts compact' },
      h('div', { class: 'where' }, icon('folder'), h('div', {}, h('small', {}, 'Installs to'), h('code', { title: i.dir }, i.dir))),
      opt('desktop', 'Desktop shortcut'), opt('startMenu', 'Start menu shortcut'), opt('launch', 'Open the app when done')),
    h('div', { class: 'actions' },
      same ? h('button', { class: 'text-danger', onclick: () => setup.switchTo('uninstall') }, 'Uninstall…') : null,
      h('button', { class: 'ghost', onclick: () => setup.close() }, same ? 'Close' : 'Cancel'),
      same ? h('button', { class: 'ghost', onclick: () => go() }, 'Reinstall') : null,
      same ? h('button', { class: 'primary', onclick: () => setup.open() }, 'Open AI Team Studio', icon('arrow'))
        : h('button', { class: 'primary', onclick: () => go() }, older ? 'Update' : 'Install', icon('arrow'))));
}
const feat = (ic, t, d) => h('li', {}, h('span', { class: 'fi' }, icon(ic)), h('div', {}, h('b', {}, t), h('span', {}, d)));
function opt(key, label, hint, warn) {
  return h('label', { class: 'opt' + (warn ? ' warn' : '') },
    h('input', { type: 'checkbox', checked: I.opts[key], onchange: (e) => { I.opts[key] = e.target.checked; } }),
    h('span', { class: 'box' }, icon('check')),
    h('span', { class: 'txt' }, h('b', {}, label), hint ? h('small', {}, hint) : null));
}

function progress() {
  const m = I.info.mode;
  const title = m === 'uninstall' ? 'Removing AI Team Studio' : m === 'update' ? `Updating to ${I.info.version}` : 'Installing AI Team Studio';
  const list = STEPS[m === 'uninstall' ? 'uninstall' : 'install'];
  const pct = Math.round(I.pct * 100);
  return h('div', { class: 'scr' },
    h('div', { class: 'eyebrow' }, m === 'uninstall' ? 'Almost done' : 'This takes a few seconds'),
    h('h1', {}, title),
    m === 'uninstall' ? null : h('div', { class: 'meter' },
      h('div', { class: 'meter-top' }, h('b', {}, `${pct}%`), h('span', { class: 'file' }, I.file)),
      h('div', { class: 'meter-track' }, h('div', { class: 'meter-fill', style: `width:${Math.max(2, pct)}%` }))),
    h('ol', { class: 'isteps' }, ...list.map(([id, label]) => {
      const p = I.progress[id] ?? { state: 'wait' };
      return h('li', { class: p.state }, h('span', { class: 'dot' }, p.state === 'ok' ? icon('check') : p.state === 'bad' ? icon('x') : null),
        h('div', {}, h('b', {}, label), p.detail && id !== 'copy' ? h('small', {}, p.detail) : id === 'copy' && p.state === 'ok' ? h('small', {}, p.detail) : null));
    })));
}

function done() {
  const m = I.info.mode;
  const burst = h('div', { class: 'burst' }, ...Array.from({ length: 12 }, (_, i) => h('i', { style: `--a:${i * 30}deg;--d:${(i % 3) * 40}ms` })), h('span', { class: 'big-check' }, icon('check')));
  if (m === 'uninstall') {
    return h('div', { class: 'scr center' }, burst, h('h1', {}, 'AI Team Studio is removed'),
      h('p', { class: 'lead' }, 'Thanks for trying it. The last files are cleaned up when you close this window.'),
      h('div', { class: 'actions center' }, h('button', { class: 'primary', onclick: () => setup.close() }, 'Close')));
  }
  return h('div', { class: 'scr center' }, burst,
    h('h1', {}, m === 'update' ? `Updated to ${I.info.version}` : 'You’re all set'),
    h('p', { class: 'lead' }, m === 'update' ? 'Opening the app again…' : 'AI Team Studio is installed. Open it and follow Get started to connect Claude Code.'),
    h('div', { class: 'actions center' },
      m === 'update' ? null : h('button', { class: 'ghost', onclick: () => setup.close() }, 'Close'),
      h('button', { class: 'primary', onclick: () => setup.open() }, 'Open AI Team Studio', icon('arrow'))));
}

function error() {
  return h('div', { class: 'scr center' }, h('span', { class: 'big-x' }, icon('x')),
    h('h1', {}, 'That didn’t work'),
    h('p', { class: 'lead' }, I.error),
    h('div', { class: 'actions center' }, h('button', { class: 'ghost', onclick: () => setup.close() }, 'Close'), h('button', { class: 'primary', onclick: () => go() }, 'Try again')));
}

async function go() {
  I.screen = 'progress'; I.progress = {}; I.pct = 0; I.file = ''; I.error = null;
  render();
  const res = await setup.start(I.opts);
  if (!res.ok) { I.error = res.error; I.screen = 'error'; render(); return; }
  await new Promise((r) => setTimeout(r, 450));
  I.screen = 'done'; render();
  if (I.info.mode === 'update' || (I.info.mode === 'install' && I.opts.launch && !I.info.preview)) setTimeout(() => setup.open(), I.info.mode === 'update' ? 1600 : 2200);
}

let raf = 0;
setup.onProgress((p) => {
  I.progress[p.id] = p;
  if (p.id === 'copy' && p.pct != null) { I.pct = p.pct; I.file = p.detail; }
  if (p.id === 'copy' && p.state === 'ok') I.pct = 1;
  if (I.screen !== 'progress' || raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    // Update in place so the bar glides instead of the screen redrawing.
    const fill = $('.meter-fill'), top = $('.meter-top b'), file = $('.meter-top .file');
    if (fill) { fill.style.width = `${Math.max(2, Math.round(I.pct * 100))}%`; top.textContent = `${Math.round(I.pct * 100)}%`; file.textContent = I.file; }
    const list = $('.isteps');
    if (list) list.replaceWith(progress().querySelector('.isteps'));
  });
});

$('#closeBtn').addEventListener('click', () => { if (I.screen !== 'progress') setup.close(); });
$('#minBtn').addEventListener('click', () => setup.minimize());

setup.info().then((info) => {
  I.info = info;
  $('#sideVer').textContent = `Version ${info.version}`;
  $('#barTitle').textContent = info.mode === 'uninstall' ? 'Uninstall AI Team Studio' : info.mode === 'update' ? 'Updating AI Team Studio' : 'AI Team Studio Setup';
  render();
  if (info.mode === 'update') go();
  if (info.preview?.screen) { // self-test previews
    Object.assign(I, info.preview.state ?? {});
    I.screen = info.preview.screen; render();
  }
});
window.__inst = { I, render, go };
}
