// Screenshots every mockup with headless Chrome over the DevTools protocol. Node only, no dependencies.
// Usage: node ui-redesign/tools/shoot.mjs [chromePath] [port]
// Desktop: 1440x900 viewport (<name>.png). Phone: 390x844 viewport at 2x (<name>.png) plus the full page (<name>-full.png).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.argv[2] || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.argv[3] || 9361);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-redesign-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--allow-file-access-from-files', 'about:blank']);
let targets;
for (let i = 0; i < 120; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (targets.length) break; } catch {} await sleep(250); }
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send('Page.enable');

async function capture(file, out, { w, h, mobile, full }) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: Boolean(mobile) });
  await send('Page.navigate', { url: pathToFileURL(file).href });
  await sleep(600);
  await js('document.fonts.ready.then(() => true)');
  await sleep(200);
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(r.result.data, 'base64'));
  if (full) {
    const height = await js('Math.ceil(document.documentElement.scrollHeight)');
    await send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: mobile ? 2 : 1, mobile: Boolean(mobile) });
    await sleep(300);
    const f = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(out.replace(/\.png$/, '-full.png'), Buffer.from(f.result.data, 'base64'));
  }
  // Basic checks: horizontal overflow and text under 12 px.
  const check = await js(`(() => { const small = [...document.querySelectorAll('body *')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.offsetParent !== null && parseFloat(getComputedStyle(e).fontSize) < 12).length; return { overflowX: document.documentElement.scrollWidth > innerWidth, small }; })()`);
  return check;
}

const report = [];
for (const vp of ['desktop', 'mobile']) {
  const dir = path.join(ROOT, 'mockups', vp);
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.html') && (!process.env.ONLY || new RegExp(process.env.ONLY).test(f))).sort()) {
    const file = path.join(dir, name);
    const out = file.replace(/\.html$/, '.png');
    const check = await capture(file, out, vp === 'desktop' ? { w: 1440, h: 900 } : { w: 390, h: 844, mobile: true, full: true });
    report.push(`${vp}/${name} overflowX=${check.overflowX} textUnder12px=${check.small}`);
    console.log(report.at(-1));
  }
}
ws.close();
chrome.kill();
