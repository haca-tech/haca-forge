// Builds the static mockup HTML files. Node only, no dependencies, no build step for the mockups themselves:
// every generated file is plain HTML that links ../../design-system/tokens.css and ../mockup.css.
// Usage: node ui-redesign/tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRAND = '../../../apps/web/public/brand';

// ── Icons (Lucide-style strokes) ─────────────────────────────────────────────
const P = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
  review: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15l2 2 4-4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  check: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M8 16H3v5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
  alert: '<path d="m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3z"/><path d="M12 9v4M12 17h.01"/>',
  userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  calcheck: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  pause: '<circle cx="12" cy="12" r="10"/><path d="M10 15V9M14 15V9"/>',
  userx: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 8 5 5M22 8l-5 5"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  arrow: '<path d="M5 12h14M13 5l7 7-7 7"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  done: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4 12 14l-3-3"/>',
};
const ic = (name, cls = '') => `<svg class="svg ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name]}</svg>`;

// ── Menus (proposed, from component-guidelines.md §Navigation) ───────────────
const ITEM = {
  dashboard: ['Dashboard', 'dashboard'], mywork: ['My Work', 'check'], calendar: ['Calendar', 'calendar'],
  published: ['Published', 'megaphone'], work: ['Work', 'film'], review: ['Review Hub', 'review'],
  team: ['Team', 'users'], reports: ['Reports', 'chart'], admin: ['Admin', 'shield'], notifications: ['Notifications', 'bell'], more: ['More', 'more'],
};
const MENUS = {
  executive: { desk: ['mywork', 'calendar', 'published', 'review', 'notifications'], phone: ['mywork', 'calendar', 'review', 'notifications'] },
  sm_manager: { desk: ['dashboard', 'mywork', 'calendar', 'published', 'work', 'review', 'team', 'reports'], phone: ['dashboard', 'mywork', 'calendar', 'work'] },
  creative_lead: { desk: ['dashboard', 'calendar', 'published', 'work', 'review', 'team', 'reports'], phone: ['dashboard', 'review', 'calendar', 'work'] },
  creative_head: { desk: ['dashboard', 'calendar', 'published', 'work', 'review', 'team', 'reports'], phone: ['dashboard', 'calendar', 'work', 'reports'] },
  admin: { desk: ['dashboard', 'calendar', 'published', 'work', 'review', 'team', 'reports', 'admin'], phone: ['dashboard', 'review', 'work', 'team'] },
};

function sidebar(menu, active, person, counts = {}) {
  const items = menu.desk.map((k) => {
    const [label, icon] = ITEM[k];
    const c = counts[k] ? `<span class="count num" aria-label="${counts[k]} waiting">${counts[k]}</span>` : '';
    return `<a href="#"${k === active ? ' aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${c}</a>`;
  }).join('\n        ');
  return `<aside class="sidebar" aria-label="Main menu">
      <div class="brand"><img src="${BRAND}/haca-teamspace-lockup.png" alt="HACA Team-Space" width="188" height="20"></div>
      <nav class="nav">
        ${items}
      </nav>
      <a class="account" href="#" aria-label="Account and settings">
        <span class="avatar">${person.initials}</span>
        <span class="who"><span class="name">${person.name}</span><br><span class="badge ${person.role}">${person.title}</span></span>
      </a>
    </aside>`;
}

function bottombar(menu, active, counts = {}) {
  return `<nav class="bottombar" aria-label="Main menu">
    ${[...menu.phone, 'more'].map((k) => {
      const [label, icon] = ITEM[k];
      const c = counts[k] ? `<span class="count num">${counts[k]}</span>` : '';
      return `<a href="#"${k === active ? ' aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${c}</a>`;
    }).join('\n    ')}
  </nav>`;
}

const topbar = (bell) => `<header class="topbar">
        <label class="search">${ic('search')}<span>Search work, plans and people</span><kbd>Ctrl K</kbd></label>
        <span class="spacer"></span>
        <button class="icon-btn" aria-label="Chat">${ic('chat')}</button>
        <button class="icon-btn" aria-label="Notifications, ${bell} new">${ic('bell')}<span class="dot-count num">${bell}</span></button>
      </header>`;

const mheader = (title, bell) => `<header class="m-header">
    <img src="${BRAND}/mark.svg" alt="HACA Team-Space">
    <span class="ttl">${title}</span>
    <button class="icon-btn" aria-label="Search">${ic('search')}</button>
    <button class="icon-btn" aria-label="Chat">${ic('chat')}</button>
    <button class="icon-btn" aria-label="Notifications, ${bell} new">${ic('bell')}<span class="dot-count num">${bell}</span></button>
  </header>`;

function page({ dir, title, body, note, menu, active, person, counts, bell }) {
  const dirName = dir === 'glass' ? 'Direction 1 · Refined glass' : 'Direction 2 · Flat SaaS';
  return `<!DOCTYPE html>
<html lang="en" data-direction="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title} · Team-Space · ${dirName}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Gayathri:wght@400;700&family=Manjari:wght@400;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../../design-system/tokens.css">
<link rel="stylesheet" href="../mockup.css">
</head>
<body>
  ${mheader(title, bell)}
  <div class="app">
    ${sidebar(menu, active, person, counts)}
    <div class="main">
      ${topbar(bell)}
      <main class="content">
${body}
      </main>
    </div>
  </div>
  ${bottombar(menu, active, counts)}
  <!-- ${note || ''} -->
</body>
</html>
`;
}

// ── Shared content ───────────────────────────────────────────────────────────
const cal = (k, name) => `<span class="cal ${k}">${name}</span>`;
const CAL = { sm: cal('sm', 'SM'), sales: cal('sales', 'Sales'), ads: cal('ads', 'Ads'), am: cal('am', 'A&amp;M'), other: cal('other', 'Other') };
const dot = '<span class="sep">·</span>';

const KIND = {
  review: ['send', 'Review', 'Review'], plan_approval: ['calcheck', 'Plan approval', 'Open plan'],
  edit_request: ['edit', 'Edit request', 'Open request'], pause_request: ['pause', 'Pause request', 'Decide'],
  access_request: ['userplus', 'Access request', 'Open requests'], request_sent_back: ['edit', 'Sent back to you', 'Open plan'],
  unowned_step: ['userx', 'No owner', 'Open work'], overdue_step: ['alert', 'Overdue', 'Open work'], post_due: ['clock', 'Post due', 'Open work'],
};

function attention(items, readOnly) {
  return items.map((it) => {
    const [icon, label, action] = KIND[it.kind];
    const btn = readOnly ? '' : `<span class="end"><a class="btn btn-ghost" href="#">${action} ${ic('arrow')}</a></span>`;
    return `<li class="row">
              <span class="kind" title="${label}">${ic(icon)}</span>
              <div class="body">
                <a class="title" href="#">${it.title}</a>
                <div class="line"><b>${label}</b>${dot}${it.cal}${it.who ? `${dot}<span>${it.who}</span>` : ''}${dot}<span>${it.reason}</span></div>
              </div>
              ${btn}
            </li>`;
  }).join('\n            ');
}

const TILES = (t) => `<div class="tiles">
          <button class="card tile"><span class="label">${ic('clock')}Due today</span><span class="value num">${t[0]}</span><span class="sub">steps</span></button>
          <button class="card tile"><span class="label">${ic('alert')}Overdue now</span><span class="value num alert">${t[1]}</span><span class="sub">steps past their due day</span></button>
          <button class="card tile"><span class="label">${ic('send')}Waiting for approval</span><span class="value num">${t[2]}</span><span class="sub">oldest 2 days</span></button>
          <button class="card tile"><span class="label">${ic('pause')}Blocked or paused</span><span class="value num">${t[3]}</span><span class="sub">steps</span></button>
          <button class="card tile"><span class="label">${ic('megaphone')}Posting today</span><span class="value num">${t[4]}</span><span class="sub">0 posted</span></button>
        </div>`;

const STAGES = [
  ['Content', 45, [22, 9, 6, 3, 5]], ['Script', 44, [26, 6, 5, 3, 4]], ['Shoot', 17, [8, 4, 3, 1, 1]],
  ['Design', 3, [1, 1, 0, 1, 0]], ['Edit', 17, [7, 5, 1, 3, 1]], ['Post', 7, [3, 1, 0, 2, 1]],
];
const board = () => `<section class="card" aria-labelledby="h-board">
          <div class="card-head"><h2 id="h-board">In progress</h2><span class="n num">133 steps</span><span class="end"><a class="btn btn-ghost" href="#">Open Work ${ic('arrow')}</a></span></div>
          <div class="stages">
            ${STAGES.map(([s, n, [p, w, c, b, o]]) => `<a class="stage" href="#"><div class="h">${s}<span class="num">${n}</span></div>
              <div class="bar" aria-hidden="true"><i style="width:${(p / n) * 100}%;background:var(--st-progress-fg)"></i><i style="width:${(w / n) * 100}%;background:#c79a3e"></i><i style="width:${(c / n) * 100}%;background:var(--st-changes-fg)"></i><i style="width:${(b / n) * 100}%;background:var(--coral)"></i></div>
              <div class="split"><span><b class="num">${p}</b> in progress · <b class="num">${w}</b> waiting</span><span><b class="num">${c}</b> changes · <b class="num">${b}</b> blocked</span>${o ? `<span class="overdue">${ic('clock')}<span class="num">${o}</span> overdue</span>` : '<span>None overdue</span>'}</div></a>`).join('\n            ')}
          </div>
        </section>`;

const COMING = [
  ['Mon 28', 'Faculty spotlight: Dr. Anitha · Shoot', 'Vishnu Prasad · SM'],
  ['Mon 28', 'Admissions open 2027 · Post', 'Sara Menon · Ads'],
  ['Tue 29', 'Exam tips carousel · Design', 'Neha Suresh · SM'],
  ['Tue 29', 'Placement results 2026 · Edit', 'Riya Thomas · Sales'],
];
const DONE = [
  ['Today', 'Student testimonial: Aswathy · Script', 'Anjali Krishnan · approved by Rahul Varma'],
  ['Today', 'New Year greeting · Design', 'Neha Suresh · approved by Fathima Rasheed'],
  ['Yest.', 'Open house invite · Post', 'Sara Menon · posted to Instagram'],
];
const mini = (rows) => rows.map(([w, t, s]) => `<li><span class="when">${w}</span><span class="t"><b>${t}</b><span>${s}</span></span></li>`).join('\n              ');
const sideCards = () => `<div class="stack">
          <section class="card" aria-labelledby="h-coming">
            <div class="card-head"><h2 id="h-coming">Coming up</h2><span class="n">Next 3 days</span><span class="end"><a class="btn btn-ghost" href="#">See all</a></span></div>
            <div class="card-body"><ul class="mini">
              ${mini(COMING)}
            </ul></div>
          </section>
          <section class="card" aria-labelledby="h-done">
            <div class="card-head"><h2 id="h-done">Just completed</h2><span class="n num">6 today · 9 yesterday</span></div>
            <div class="card-body"><ul class="mini">
              ${mini(DONE)}
            </ul></div>
          </section>
        </div>`;

function dashboard({ subtitle, canPlan, readOnly, items, total, atLimit, tiles }) {
  const plan = canPlan ? `<a class="btn btn-primary" href="#">${ic('plus')}New plan</a>` : '';
  const ro = readOnly ? `<p class="readonly-note">${ic('eye')}You can view everything here. Approvals and changes are made by the Creative Manager and Marketing Growth Manager.</p>` : '';
  return `        <div class="page-head">
          <div><h1>Dashboard</h1><p>${subtitle}</p></div>
          <div class="toolbar">
            <label class="field"><span>Calendar</span><span class="select">All calendars ${ic('chevron')}</span></label>
            <span class="updated">Updated just now</span>
            <button class="btn btn-secondary" aria-label="Refresh">${ic('refresh')}<span class="hide-phone">Refresh</span></button>
            ${plan}
          </div>
        </div>
        <div class="stack">
        <div class="panel">${TILES(tiles)}</div>
        ${atLimit ? `<a class="notice-link" href="#">${ic('users')}<u>${atLimit} people are at their step limit</u> ${ic('arrow')}</a>` : ''}
        <div class="panel"><div class="grid-2">
          <section class="card" aria-labelledby="h-att">
            <div class="card-head"><h2 id="h-att">Needs attention</h2><span class="n num">${total}</span><span class="end"><a class="btn btn-ghost" href="#">See all ${total}</a></span></div>
            <div class="card-body">
              ${ro}
              <ul class="rows">
            ${attention(items, readOnly)}
              </ul>
            </div>
          </section>
          ${sideCards()}
        </div></div>
        <div class="panel">${board()}</div>
        </div>`;
}

// ── Attention lists per role (kinds from dashboardV2.service.js attentionScope) ──
const A = {
  review1: { kind: 'review', title: 'Student testimonial: Aswathy · Content', cal: CAL.sm, who: 'Anjali Krishnan', reason: 'waiting 2 days' },
  review2: { kind: 'review', title: 'Admissions open 2027 reel · Edit', cal: CAL.ads, who: 'Riya Thomas', reason: 'waiting 1 day' },
  review3: { kind: 'review', title: 'Faculty spotlight: Dr. Anitha · Shoot', cal: CAL.sm, who: 'Aditya Menon', reason: 'waiting today' },
  plan: { kind: 'plan_approval', title: 'SM Calendar · January week 1', cal: CAL.sm, who: 'Sara Menon', reason: '12 rows to approve' },
  edit: { kind: 'edit_request', title: 'Placement results 2026 · change post date', cal: CAL.sales, who: 'Sara Menon', reason: 'asked 1 day ago' },
  pause: { kind: 'pause_request', title: 'Exam tips carousel · Design', cal: CAL.sm, who: 'Neha Suresh', reason: 'waiting on final exam dates' },
  access: { kind: 'access_request', title: 'Kiran Babu', cal: '<span>Access requested as Executive</span>', who: '', reason: '1 day ago' },
  sentback: { kind: 'request_sent_back', title: 'SM Calendar · January week 2', cal: CAL.sm, who: 'Rahul Varma', reason: 'changes requested on 2 rows' },
  unowned: { kind: 'unowned_step', title: 'Open house invite · Shoot', cal: CAL.am, who: '', reason: 'due 28 Dec' },
  overdue: { kind: 'overdue_step', title: 'New Year greeting · Edit', cal: CAL.sm, who: 'Kiran Babu', reason: '<span class="overdue">1 day overdue</span>' },
  post: { kind: 'post_due', title: 'Admissions open 2027 · Post', cal: CAL.ads, who: 'Sara Menon', reason: 'post due today' },
};

const PEOPLE = {
  creative_lead: { name: 'Rahul Varma', initials: 'RV', role: 'creative_lead', title: 'Creative Manager' },
  sm_manager: { name: 'Sara Menon', initials: 'SM', role: 'sm_manager', title: 'SM Manager' },
  admin: { name: 'Arun Nair', initials: 'AN', role: 'admin', title: 'Admin' },
  creative_head: { name: 'Meera Pillai', initials: 'MP', role: 'creative_head', title: 'Marketing Head' },
  executive: { name: 'Anjali Krishnan', initials: 'AK', role: 'executive', title: 'Executive' },
};

const SCREENS = [
  {
    file: 'creative_lead-dashboard', role: 'creative_lead', active: 'dashboard', title: 'Dashboard', bell: 6, counts: { review: 13 },
    note: 'Seen by: Creative Manager (creative_lead) and Marketing Growth Manager (growth_lead). Same permissions, same screen.',
    body: () => dashboard({ subtitle: 'What is happening now and what needs you.', tiles: [4, 4, 13, 9, 2], atLimit: 3, total: 8,
      items: [A.review1, A.review2, A.plan, A.edit, A.pause, A.review3] }),
  },
  {
    file: 'sm_manager-dashboard', role: 'sm_manager', active: 'dashboard', title: 'Dashboard', bell: 4, counts: { review: 2 },
    note: 'Seen by: SM Manager. Only role with New plan (calendar.plan and not admin). Attention = operations + its own requests sent back.',
    body: () => dashboard({ subtitle: 'What is happening now and what needs you.', tiles: [4, 4, 13, 9, 2], atLimit: 3, total: 7, canPlan: true,
      items: [A.sentback, A.post, A.unowned, A.overdue] }),
  },
  {
    file: 'admin-dashboard', role: 'admin', active: 'dashboard', title: 'Dashboard', bell: 9, counts: { review: 13, admin: 1 },
    note: 'Seen by: Admin. Attention covers every kind, including access requests.',
    body: () => dashboard({ subtitle: 'What is happening now and what needs you.', tiles: [4, 4, 13, 9, 2], atLimit: 3, total: 16,
      items: [A.review1, A.plan, A.access, A.edit, A.unowned, A.overdue] }),
  },
  {
    file: 'creative_head-dashboard', role: 'creative_head', active: 'dashboard', title: 'Dashboard', bell: 3, counts: {},
    note: 'Seen by: Marketing Head (creative_head), Production Head (production_head) and Viewer. Read-only: no action buttons; rows open for reading. Viewer differs: menu is Dashboard, Calendar, Published, Work, Reports; no "step limit" link (no people.view); contact details redacted.',
    body: () => dashboard({ subtitle: 'What is happening now across the team.', tiles: [4, 4, 13, 9, 2], atLimit: 3, total: 15, readOnly: true,
      items: [A.review1, A.plan, A.pause, A.unowned, A.overdue, A.post] }),
  },
];

// ── Executive: My Work ───────────────────────────────────────────────────────
const TODO = [
  ['Poster: Open house invite · Content', CAL.sm, 'Due 27 Dec', 'progress', 'In progress'],
  ['Reel: Admissions open 2027 · Script', CAL.ads, 'Due 28 Dec', 'not-started', 'Not started'],
  ['Static post: Exam tips · Content', CAL.sm, 'Due 28 Dec', 'changes', 'Changes requested'],
  ['Static post: Placement results · Content', CAL.sales, 'Due 29 Dec', 'not-started', 'Not started'],
];
const FEEDBACK = [
  ['Reel: Faculty spotlight · Script', 'Rahul Varma · 27 Dec', 'approved', 'Approved'],
  ['Reel: Student testimonial · Script', 'Rahul Varma · 25 Dec', 'approved', 'Approved'],
  ['Poster: Exam tips · Content', 'Fathima Rasheed · 25 Dec', 'changes', 'Changes requested'],
];
const myWork = () => `        <div class="page-head">
          <div><h1>My Work</h1><p>Your steps, due dates and feedback.</p></div>
          <div class="toolbar">
            <label class="field"><span>Calendar</span><span class="select">All calendars ${ic('chevron')}</span></label>
          </div>
        </div>
        <div class="stack">
        <div class="panel"><div class="grid-2">
          <div class="stack">
            <section class="card now" aria-labelledby="h-now">
              <span class="eyebrow">Right now</span>
              <h3 id="h-now">Poster: Open house invite · Content</h3>
              <div class="facts"><span>${CAL.sm}</span><span>${ic('play')}Working for 1 d 2 h</span><span>${ic('calendar')}Due 27 Dec</span></div>
              <div class="actions"><a class="btn btn-primary" href="#">${ic('link')}Submit link</a><a class="btn btn-secondary" href="#">Open step</a></div>
              <span class="meta">Also in progress: 3 more steps, listed below.</span>
            </section>
            <section class="card" aria-labelledby="h-todo">
              <div class="card-head"><h2 id="h-todo">To do next</h2><span class="n num">45</span><span class="end"><a class="btn btn-ghost" href="#">See all 45</a></span></div>
              <div class="card-body"><ul class="rows">
                ${TODO.map(([t, c, due, tone, st]) => `<li class="row"><div class="body"><a class="title" href="#">${t}</a><div class="line">${c}${dot}<span>${due}</span></div></div><span class="end"><span class="chip ${tone}">${st}</span></span></li>`).join('\n                ')}
              </ul></div>
            </section>
          </div>
          <div class="stack">
            <div class="tiles t4" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              <button class="card tile"><span class="label">Due today</span><span class="value num">1</span><span class="sub">step</span></button>
              <button class="card tile"><span class="label">Overdue</span><span class="value num">0</span><span class="sub">steps</span></button>
              <button class="card tile"><span class="label">Changes requested</span><span class="value num">1</span><span class="sub">step</span></button>
              <button class="card tile"><span class="label">Waiting approval</span><span class="value num">2</span><span class="sub">steps</span></button>
            </div>
            <section class="card" aria-labelledby="h-fb">
              <div class="card-head"><h2 id="h-fb">Recent feedback</h2><span class="end"><a class="btn btn-ghost" href="#">Review Hub</a></span></div>
              <div class="card-body"><ul class="rows">
                ${FEEDBACK.map(([t, s, tone, st]) => `<li class="row"><div class="body"><a class="title" href="#">${t}</a><div class="line"><span>${s}</span></div></div><span class="end"><span class="chip ${tone}">${st}</span></span></li>`).join('\n                ')}
              </ul></div>
            </section>
            <section class="card" aria-labelledby="h-week">
              <div class="card-head"><h2 id="h-week">My week</h2><span class="n">21-27 Dec</span><span class="end"><a class="btn btn-ghost" href="#">My report</a></span></div>
              <div class="week"><div><b class="num">10</b><span>Completed</span></div><div><b class="num">10</b><span>On time</span></div><div><b class="num">0</b><span>Late</span></div><div><b class="num">2</b><span>Pending</span></div></div>
            </section>
          </div>
        </div></div>
        <div class="panel"><section class="card" aria-labelledby="h-all">
          <div class="card-head"><h2 id="h-all">All my steps</h2><span class="end"><a class="btn btn-ghost" href="#">${ic('search')}<span class="hide-phone">Search</span></a></span></div>
          <div class="tabs" role="tablist"><a aria-selected="true" href="#">Today <span class="n">(1)</span></a><a href="#">This week <span class="n">(9)</span></a><a href="#">Later <span class="n">(35)</span></a><a href="#">Overdue <span class="n">(0)</span></a></div>
          <table class="table hide-phone"><thead><tr><th>Work · step</th><th>Calendar</th><th>Status</th><th>Due</th><th>Started</th></tr></thead><tbody>
            <tr><td class="t">Poster: Open house invite · Content</td><td>${CAL.sm}</td><td><span class="chip progress">In progress</span></td><td>27 Dec</td><td>25 Dec</td></tr>
          </tbody></table>
          <div class="pager hide-phone"><span>Showing 1 of 1</span></div>
        </section></div>
        </div>`;

SCREENS.push({
  file: 'executive-my-work', role: 'executive', active: 'mywork', title: 'My Work', bell: 5, counts: { review: 1 },
  note: 'Seen by: Executive (worker: Writer, Cinematographer, Graphic Designer, Video Editor, All Rounder). Own work only: no team data, no other people\'s contacts. Elapsed time is their own, since Start; no countdowns.',
  body: myWork,
});

// ── Write ────────────────────────────────────────────────────────────────────
const written = [];
for (const s of SCREENS) {
  for (const dir of ['glass', 'flat']) {
    const html = page({ dir, title: s.title, body: s.body(), note: s.note, menu: MENUS[s.role], active: s.active, person: PEOPLE[s.role], counts: s.counts, bell: s.bell });
    for (const vp of ['desktop', 'mobile']) {
      const out = path.join(ROOT, 'mockups', vp, `${s.file}--${dir}.html`);
      fs.writeFileSync(out, html);
      written.push(path.relative(ROOT, out));
    }
  }
}
fs.writeFileSync(path.join(ROOT, 'tools', 'screens.json'), JSON.stringify(SCREENS.map((s) => ({ file: s.file, role: s.role, title: s.title, note: s.note })), null, 2));
console.log(written.length, 'files');
