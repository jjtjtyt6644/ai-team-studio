// Updates from GitHub Releases. For a git checkout (how this app is installed),
// "update" fast-forwards to the release tag, reinstalls packages if they
// changed, and relaunches. Anything else opens the release page instead.
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const pkg = require('../package.json');
const REPO = (pkg.repository?.url ?? pkg.repository ?? '').replace(/^.*github\.com[/:]/, '').replace(/\.git$/, '');

function cmp(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

async function check(current) {
  if (!REPO) return { ok: false, error: 'No GitHub repository set in package.json.' };
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ai-team-studio-updater' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return { ok: true, current, latest: null, newer: false, note: 'No releases published yet.' };
    if (!res.ok) return { ok: false, error: `GitHub answered ${res.status}. The repository may be private or rate limited.` };
    const rel = await res.json();
    const exe = (rel.assets ?? []).find((a) => /^AI-Team-Studio-Setup-[\d.]+\.exe$/.test(a.name));
    const sum = exe && rel.assets.find((a) => a.name === `${exe.name}.sha256`);
    return { ok: true, current, latest: rel.tag_name, newer: cmp(rel.tag_name, current) > 0, notes: rel.body ?? '', url: rel.html_url, published: rel.published_at,
      asset: exe && sum ? { name: exe.name, size: exe.size, url: exe.browser_download_url, sumUrl: sum.browser_download_url } : null };
  } catch (err) {
    return { ok: false, error: `Couldn't reach GitHub: ${err.message}` };
  }
}

const run = (cmd, args, cwd) => new Promise((resolve, reject) => {
  execFile(cmd, args, { cwd, windowsHide: true, shell: process.platform === 'win32' && cmd === 'npm', timeout: 300_000 }, (err, stdout, stderr) =>
    (err ? reject(new Error((stderr || stdout || err.message).trim())) : resolve(stdout.trim())));
});
const hashFile = (f) => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch { return ''; } };

/** Fast-forward a git checkout to the latest release. The tag is looked up here,
 *  never taken from the renderer. Returns { ok, needsRestart, message }. */
async function install(appDir, current) {
  const info = await check(current);
  if (!info.ok) return { ok: false, message: info.error };
  if (!info.newer) return { ok: false, message: 'You already have the latest version.' };
  const tag = info.latest;
  if (!/^v?\d+\.\d+\.\d+$/.test(tag)) return { ok: false, message: `Unexpected release tag "${tag}". Not updating.` };
  if (!fs.existsSync(path.join(appDir, '.git'))) return { ok: false, openPage: true, url: info.url, message: 'This copy is not a git checkout, so it can’t update itself. Opening the release page instead.' };
  try {
    const origin = await run('git', ['remote', 'get-url', 'origin'], appDir);
    if (!origin.replace(/\.git$/, '').toLowerCase().endsWith(`github.com/${REPO}`.toLowerCase())) return { ok: false, message: `This copy pulls from ${origin}, not ${REPO}. Not updating.` };
    const dirty = await run('git', ['status', '--porcelain', '--untracked-files=no'], appDir);
    if (dirty) return { ok: false, message: 'You have local edits to the app’s files. Commit or undo them, then try again.' };
    const lockBefore = hashFile(path.join(appDir, 'package-lock.json'));
    await run('git', ['fetch', '--tags', 'origin'], appDir);
    await run('git', ['merge', '--ff-only', `refs/tags/${tag}`], appDir);
    if (hashFile(path.join(appDir, 'package-lock.json')) !== lockBefore) await run('npm', ['install', '--no-audit', '--no-fund'], appDir);
    return { ok: true, needsRestart: true, message: `Updated to ${tag}. Restarting…` };
  } catch (err) {
    return { ok: false, message: `Update failed: ${err.message}` };
  }
}

/** Packaged app: download the new installer, check its SHA-256, and return its path.
 *  The caller starts it with --update and quits; the installer swaps the files and reopens the app. */
async function downloadInstaller(current, onProgress) {
  const info = await check(current);
  if (!info.ok) return { ok: false, message: info.error };
  if (!info.newer) return { ok: false, message: 'You already have the latest version.' };
  const a = info.asset;
  if (!a) return { ok: false, openPage: true, url: info.url, message: 'This release has no installer attached. Opening the release page instead.' };
  const okHost = (u) => /^https:\/\/github\.com\//.test(u);
  if (!okHost(a.url) || !okHost(a.sumUrl)) return { ok: false, message: 'Unexpected download address. Not updating.' };
  try {
    const sumRes = await fetch(a.sumUrl, { signal: AbortSignal.timeout(20_000) });
    const expected = (await sumRes.text()).trim().split(/\s+/)[0].toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(expected)) return { ok: false, message: 'The release checksum is unreadable. Not updating.' };
    const res = await fetch(a.url, { signal: AbortSignal.timeout(15 * 60_000) });
    if (!res.ok || !res.body) return { ok: false, message: `Download failed (${res.status}).` };
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ai-team-studio-update-')); // fresh, unguessable folder
    const file = path.join(dir, a.name);
    const out = fs.createWriteStream(file);
    const hash = crypto.createHash('sha256');
    let got = 0, last = 0;
    for await (const chunk of res.body) {
      hash.update(chunk); got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      if (Date.now() - last > 120) { last = Date.now(); onProgress?.(got / (a.size || got)); }
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    onProgress?.(1);
    if (hash.digest('hex') !== expected) { fs.rmSync(file, { force: true }); return { ok: false, message: 'The download didn’t match its checksum, so it was deleted. Try again later.' }; }
    return { ok: true, file, latest: info.latest };
  } catch (err) {
    return { ok: false, message: `Update failed: ${err.message}` };
  }
}

module.exports = { check, install, downloadInstaller, cmp, REPO };
