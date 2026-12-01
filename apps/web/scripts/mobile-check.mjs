// Mobile layout check (docs/UI.md §7). Signs in as each account and visits every route the role can
// see at each width; fails on sideways page scroll, an element wider than the screen, an input under
// 16px below 768px, or a console error. Touch targets under 44px are reported (--strict-taps fails on them).
//
// Run ONLY against a test API and a disposable database (never port 8080). Puppeteer comes from a
// global install (npm i -g puppeteer), so nothing is added to package.json.
//
//   MOBILE_CHECK_BASE=http://127.0.0.1:5199
//   MOBILE_CHECK_ACCOUNTS="admin=admin@example.invalid,worker=writer@example.invalid"
//   MOBILE_CHECK_PASSWORD=...
//   node apps/web/scripts/mobile-check.mjs <out-dir> [--widths=360,390,768] [--shots=390,1440] [--only=/my-work,@work] [--strict-taps]
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { createRequire } from 'module';

const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
const require = createRequire(path.join(globalRoot, '/'));
const puppeteer = require('puppeteer');

const OUT = path.resolve(process.argv[2] || 'mobile-check-out');
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=')[1];
const WIDTHS = arg('widths', '360,390,768').split(',').map(Number);
const SHOTS = arg('shots', '').split(',').filter(Boolean).map(Number);
const ONLY = arg('only', '');
const BASE = (process.env.MOBILE_CHECK_BASE || 'http://127.0.0.1:5199').replace(/\/$/, '');
if (/:8080/.test(BASE)) throw new Error('refusing port 8080: point MOBILE_CHECK_BASE at a test web app');
const PASSWORD = process.env.MOBILE_CHECK_PASSWORD || '';
const ACCOUNTS = Object.fromEntries(
  (process.env.MOBILE_CHECK_ACCOUNTS || '').split(',').filter(Boolean).map((pair) => pair.split('=').map((x) => x.trim()))
);
const ROLES = Object.keys(ACCOUNTS);
if (!ROLES.length || !PASSWORD) throw new Error('set MOBILE_CHECK_ACCOUNTS ("label=email,...") and MOBILE_CHECK_PASSWORD');
fs.mkdirSync(OUT, { recursive: true });

const ROUTES = [
  '/dashboard', '/my-work', '/calendar', '/calendar/plan-grid', '/published', '/work', '@work', '@work/review',
  '@work/workspace', '/feedback', '/feedback/review-studio', '/workload', '/team', '@team', '@team/report', '/todo', '/issues', '/reports',
  '/people', '/admin/users', '/admin/live', '/admin/access-requests', '/settings/access', '/profile', '/settings',
  '/chat', '/account', '/notifications',
].filter((r) => !ONLY || ONLY.split(',').includes(r));
const PUBLIC = ['/login', '/set-password', '/unauthorized'];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
const results = [];

function measureInPage(W) {
  const vw = W;
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
  };
  const name = (el) => {
    const id = el.getAttribute('data-testid') || el.id;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const txt = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return `${el.tagName.toLowerCase()}${id ? `#${id}` : ''}${cls ? `.${cls}` : ''}${txt ? ` "${txt}"` : ''}`;
  };
  // Clipped by a horizontal scroller / overflow-hidden ancestor (then it is not page overflow).
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (ox !== 'visible') return true;
    }
    return false;
  };
  const docOverflow = document.documentElement.scrollWidth - vw;
  const wide = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) {
      if (clipped(el)) continue;
      if (getComputedStyle(el).position === 'fixed' && r.left >= vw) continue; // off-canvas drawer
      const parentBad = el.parentElement && wide.some((w) => w.el === el.parentElement);
      if (!parentBad) wide.push({ el, d: name(el), right: Math.round(r.right), w: Math.round(r.width) });
    }
  }
  const smallInputs = [];
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=range]), select, textarea')) {
    if (!vis(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (W < 768 && fs < 16) smallInputs.push(`${name(el)} ${fs}px`);
  }
  const smallTaps = [];
  for (const el of document.querySelectorAll('button, [role=button], [role=tab], [role=menuitem], select, a[href], input[type=checkbox], input[type=radio], summary')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight * 3) continue;
    // Inline text links inside a sentence are exempt (WCAG 2.5.8 inline exception).
    if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.parentElement && /P|SPAN|LI/.test(el.parentElement.tagName)) continue;
    // A small control inside a bigger tappable label/row is fine.
    const lab = el.closest('label');
    if (lab && lab.getBoundingClientRect().height >= 44) continue;
    // A stretched-link overlay (::after absolute inset-0) makes the whole row the target.
    const after = getComputedStyle(el, '::after');
    if (after.content !== 'none' && after.position === 'absolute') {
      const host = el.closest('.relative') || el.parentElement;
      const hr = host.getBoundingClientRect();
      if (hr.width >= 44 && hr.height >= 44) continue;
    }
    if (r.width < 44 || r.height < 44) smallTaps.push(`${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  let smallText = 0;
  const smallTextSamples = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!el.childNodes.length || !vis(el)) continue;
    if (el instanceof SVGElement || el.id === 'recharts_measurement_span') continue; // chart labels (docs/UI.md §7.3)
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!hasText) continue;
    const f = parseFloat(getComputedStyle(el).fontSize);
    if (f < 12) {
      smallText++;
      if (smallTextSamples.length < 4) smallTextSamples.push(`${name(el)} ${f}px`);
    }
  }
  return {
    path: location.pathname,
    docOverflow,
    wide: wide.slice(0, 6).map((w) => `${w.d} right=${w.right} w=${w.w}`),
    wideCount: wide.length,
    smallInputs: smallInputs.slice(0, 6),
    smallInputCount: smallInputs.length,
    smallTaps: smallTaps.slice(0, 6),
    smallTapCount: smallTaps.length,
    smallText,
    smallTextSamples,
  };
}

async function login(key) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|favicon|socket|Failed to fetch|AbortError/i.test(m.text()) && errors.push(m.text().slice(0, 160)));
  await page.setRequestInterception(true);
  page.on('request', (r) => (/:8080\b/.test(r.url()) ? r.abort() : r.continue()));
  await page.setViewport({ width: 1440, height: 900 });
  if (key) {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
    await page.type('input[type="email"]', ACCOUNTS[key]);
    await page.type('input[type="password"]', PASSWORD);
    await Promise.all([page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 30000 }), page.click('button[type="submit"]')]);
    await wait(800);
  }
  return { page, ctx, errors };
}

async function firstLink(page, prefix, from) {
  await page.goto(`${BASE}${from}`, { waitUntil: 'networkidle2' });
  await wait(1200);
  return page.evaluate((p) => {
    const a = [...document.querySelectorAll('a[href]')].map((x) => x.getAttribute('href')).find((h) => new RegExp(`^${p}/[A-Za-z0-9]{8,}$`).test(h));
    return a || null;
  }, prefix);
}

async function auditRoute(page, errors, role, route) {
  errors.length = 0;
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle2', timeout: 45000 }).catch(() => {});
  await wait(1500);
  const landed = await page.evaluate(() => location.pathname);
  if (landed.startsWith('/unauthorized') || (landed !== route && !landed.startsWith(route.split('?')[0]))) {
    return; // role cannot see it
  }
  const safe = route.replace(/[^a-z0-9]+/gi, '_');
  for (const width of [...new Set([...WIDTHS, ...SHOTS])].sort((a, b) => a - b)) {
    const height = width < 768 ? 844 : width < 1024 ? 1024 : 900;
    await page.setViewport({ width, height, isMobile: width < 768, hasTouch: width < 1024 });
    await wait(500);
    if (WIDTHS.includes(width)) {
      const m = await page.evaluate(measureInPage, width);
      results.push({ role, route, width, ...m, errors: [...errors] });
    }
    if (SHOTS.includes(width)) {
      await page.screenshot({ path: path.join(OUT, `${role}${safe}@${width}.png`), fullPage: true }).catch(() => {});
    }
  }
}

for (const role of ROLES) {
  const { page, ctx, errors } = await login(role);
  const work = await page.evaluate(async () => {
    for (const u of ['/api/work?allWork=true', '/api/work']) {
      const r = await fetch(u, { credentials: 'include' });
      if (!r.ok) continue;
      const j = await r.json();
      const list = j.data || [];
      const it = list.find((x) => (x.title || '').length > 60) || list[0];
      if (it) return `/work/${it._id}`;
    }
    return null;
  }).catch(() => null);
  const team = await firstLink(page, '/team', '/team').catch(() => null);
  for (const r of ROUTES) {
    let route = r;
    if (r.startsWith('@work')) { if (!work) continue; route = r.replace('@work', work); }
    if (r.startsWith('@team')) { if (!team) continue; route = r.replace('@team', team); }
    await auditRoute(page, errors, role, route);
  }
  await ctx.close();
  console.log(`done ${role}`);
}
if (!ONLY) {
  const { page, ctx, errors } = await login(null);
  for (const r of PUBLIC) await auditRoute(page, errors, 'public', r);
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(results, null, 1));

const hard = results.filter((x) => x.docOverflow > 0 || x.wideCount > 0 || x.smallInputCount > 0 || x.errors.length);
const byRoute = {};
for (const x of results) {
  const k = `${x.route.replace(/[0-9a-f]{24}/g, ':id')}`;
  const b = (byRoute[k] ||= { overflow: new Set(), inputs: new Set(), taps: 0, text: 0, errors: new Set() });
  if (x.docOverflow > 0 || x.wideCount > 0) b.overflow.add(x.width);
  if (x.smallInputCount) b.inputs.add(x.width);
  b.taps = Math.max(b.taps, x.smallTapCount);
  b.text = Math.max(b.text, x.smallText);
  x.errors.forEach((e) => b.errors.add(e));
}
for (const [k, b] of Object.entries(byRoute)) {
  console.log(`${k.padEnd(34)} overflow@[${[...b.overflow]}] smallInputs@[${[...b.inputs]}] smallTaps≤${b.taps} smallText≤${b.text}${b.errors.size ? ` ERRORS: ${[...b.errors].join(' | ')}` : ''}`);
}
const tapFails = results.filter((x) => x.smallTapCount > 0).length;
console.log(`\n${results.length} page×width checks; ${hard.length} with hard failures; ${tapFails} with small tap targets`);
process.exit(hard.length || (process.argv.includes('--strict-taps') && tapFails) ? 1 : 0);
