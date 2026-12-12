// Renders the logo to assets/icon.png. Run with: npx electron scripts/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const SIZE = 256;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${SIZE}" height="${SIZE}">
  <rect x="2" y="2" width="60" height="60" rx="16" fill="#b8f5d0"/>
  <g stroke="#0b0b0b" stroke-linecap="round">
    <circle cx="32" cy="32" r="17" fill="none" stroke-width="1.6" stroke-dasharray="3 4" opacity=".55"/>
    <line x1="32" y1="32" x2="32" y2="15" stroke-width="2.6"/><line x1="32" y1="32" x2="46.7" y2="40.5" stroke-width="2.6"/><line x1="32" y1="32" x2="17.3" y2="40.5" stroke-width="2.6"/>
  </g>
  <g fill="#0b0b0b"><circle cx="32" cy="15" r="5"/><circle cx="46.7" cy="40.5" r="5"/><circle cx="17.3" cy="40.5" r="5"/><circle cx="32" cy="32" r="7.5"/></g>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: SIZE, height: SIZE, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } });
  await win.loadURL(`data:text/html,<style>html,body{margin:0;background:transparent}</style>${encodeURIComponent(svg)}`);
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
  fs.mkdirSync(path.join(__dirname, '..', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), img.toPNG());
  fs.writeFileSync(path.join(__dirname, '..', 'assets', 'logo.svg'), svg);
  app.quit();
});
