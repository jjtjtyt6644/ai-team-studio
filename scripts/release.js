// Publishes dist\AI-Team-Studio-Setup-<version>.exe and its .sha256 as GitHub release v<version>.
// Run `npm run dist` first. Release notes come from this version's CHANGELOG section.
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const name = `AI-Team-Studio-Setup-${version}.exe`;
const exe = path.join(root, 'dist', name);
if (!fs.existsSync(exe)) throw new Error(`Missing ${exe}. Run npm run dist first.`);

const sum = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
const sumFile = `${exe}.sha256`;
fs.writeFileSync(sumFile, `${sum}  ${name}\n`);

const log = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
const section = (log.split(/^## /m).find((s) => s.startsWith(version)) ?? '').split('\n').slice(1).join('\n').trim();
const notes = `${section}\n\n**Download** \`${name}\` below and run it. Existing copies update themselves.\n\nSHA-256: \`${sum}\``;
const notesFile = path.join(root, 'dist', 'notes.md');
fs.writeFileSync(notesFile, notes);

execFileSync('gh', ['release', 'create', `v${version}`, exe, sumFile, '--title', `v${version}`, '--notes-file', notesFile, '--target', 'main'], { stdio: 'inherit', cwd: root });
console.log(`Released v${version} (${sum})`);
