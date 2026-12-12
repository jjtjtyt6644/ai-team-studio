// Claude Code subagent files: Markdown with YAML frontmatter, in
// ~/.claude/agents (all projects) or <project>/.claude/agents (one project).
const fs = require('fs');
const os = require('os');
const path = require('path');

const USER_DIR = path.join(os.homedir(), '.claude', 'agents');
const dirFor = (scope, projectDir) => (scope === 'project' ? path.join(projectDir, '.claude', 'agents') : USER_DIR);

function parse(file) {
  const text = fs.readFileSync(file, 'utf8');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta = {};
  if (m) for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_-]+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
  }
  return { file, name: meta.name ?? path.basename(file, '.md'), description: meta.description ?? '', tools: meta.tools ?? '', model: meta.model ?? '', prompt: m ? m[2].trim() : text };
}

function list(projectDirs = []) {
  const out = [];
  const scan = (dir, scope, project) => {
    let names = [];
    try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.md')); } catch { return; }
    for (const f of names) { try { out.push({ ...parse(path.join(dir, f)), scope, project }); } catch { /* unreadable */ } }
  };
  scan(USER_DIR, 'user', null);
  for (const p of new Set(projectDirs.filter(Boolean))) scan(dirFor('project', p), 'project', p);
  return out;
}

const yamlValue = (v) => (/[:#\n"'\[\]{}]|^\s|\s$/.test(v) ? JSON.stringify(v) : v);

function build({ name, description, tools, model, prompt }) {
  const lines = ['---', `name: ${name}`, `description: ${yamlValue(description.replace(/\s+/g, ' ').trim())}`];
  if (tools?.length) lines.push(`tools: ${tools.join(', ')}`);
  if (model && model !== 'inherit-default') lines.push(`model: ${model}`);
  lines.push('---', '', prompt.trim(), '');
  return lines.join('\n');
}

function validate(a) {
  const errors = [];
  if (!/^[a-z][a-z0-9-]{1,48}$/.test(a.name ?? '')) errors.push('Name: lowercase letters, digits and hyphens, starting with a letter.');
  if ((a.description ?? '').trim().length < 20) errors.push('Description: write at least a sentence saying when Claude should use this agent.');
  if ((a.prompt ?? '').trim().length < 20) errors.push('Instructions: write at least a sentence telling the agent how to work.');
  if (a.scope === 'project' && !(a.projectDir && fs.existsSync(a.projectDir))) errors.push('Pick the project folder this agent belongs to.');
  if (!(a.tools ?? []).every((t) => /^[A-Za-z0-9_-]+$/.test(t))) errors.push('Tools: names may only use letters, digits, - and _.');
  if (a.model && !['inherit', 'inherit-default', 'sonnet', 'opus', 'haiku'].includes(a.model)) errors.push('Model: pick one from the list.');
  return errors;
}

function save(a, { overwrite = false } = {}) {
  const errors = validate(a);
  if (errors.length) return { ok: false, errors };
  const dir = dirFor(a.scope, a.projectDir);
  const file = path.join(dir, `${a.name}.md`);
  if (fs.existsSync(file) && !overwrite) return { ok: false, exists: true, file, errors: [`An agent named "${a.name}" already exists here.`] };
  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.writeFileSync(file, build(a), { encoding: 'utf8', flag: overwrite ? 'w' : 'wx' }); // wx: never clobber silently
  } catch (err) {
    if (err.code === 'EEXIST') return { ok: false, exists: true, file, errors: [`An agent named "${a.name}" already exists here.`] };
    throw err;
  }
  return { ok: true, file, errors: [] };
}

module.exports = { list, save, build, validate, USER_DIR };
