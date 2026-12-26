// Shared pieces for the mockup builders (no dependencies).
export const BRAND = '../../../apps/web/public/brand';

// ── Icons (Lucide-style strokes) ─────────────────────────────────────────────
export const P = {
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
  back: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
  pen: '<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18z"/><path d="M2 2l7.6 7.6"/><circle cx="11" cy="11" r="2"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  star: '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  done: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4 12 14l-3-3"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  laptop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/>',
  smartphone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  zoomin: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
  zoomout: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M8 11h6"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
};
export const ic = (name, cls = '') => `<svg class="svg ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name]}</svg>`;

// ── Menus (proposed, from component-guidelines.md §Navigation) ───────────────
export const ITEM = {
  dashboard: ['Dashboard', 'dashboard'], mywork: ['My Work', 'check'], calendar: ['Calendar', 'calendar'],
  published: ['Published', 'megaphone'], work: ['Work', 'film'], review: ['Review Hub', 'review'],
  team: ['Team', 'users'], reports: ['Reports', 'chart'], admin: ['Admin', 'shield'], notifications: ['Notifications', 'bell'], more: ['More', 'more'],
};
export const MENUS = {
  executive: { desk: ['mywork', 'calendar', 'published', 'review', 'notifications'], phone: ['mywork', 'calendar', 'review', 'notifications'] },
  sm_manager: { desk: ['dashboard', 'mywork', 'calendar', 'published', 'work', 'review', 'team', 'reports'], phone: ['dashboard', 'mywork', 'calendar', 'work'] },
  creative_lead: { desk: ['dashboard', 'calendar', 'published', 'work', 'review', 'team', 'reports'], phone: ['dashboard', 'review', 'calendar', 'work'] },
  creative_head: { desk: ['dashboard', 'calendar', 'published', 'work', 'review', 'team', 'reports'], phone: ['dashboard', 'calendar', 'work', 'reports'] },
  admin: { desk: ['dashboard', 'calendar', 'published', 'work', 'review', 'team', 'reports', 'admin'], phone: ['dashboard', 'review', 'work', 'team'] },
};

export function sidebar(menu, active, person, counts = {}) {
  const items = menu.desk.map((k) => {
    const [label, icon] = ITEM[k];
    const c = counts[k] ? `<span class="count num" aria-label="${counts[k]} waiting">${counts[k]}</span>` : '';
    return `<a href="#"${k === active ? ' aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${c}</a>`;
  }).join('\n        ');
  return `<aside class="sidebar" aria-label="Main menu">
      <div class="brand"><img class="lockup" src="${BRAND}/haca-teamspace-lockup.png" alt="HACA Team-Space" width="188" height="20"><img class="mark" src="${BRAND}/mark.svg" alt="HACA Team-Space" width="24" height="24"></div>
      <nav class="nav">
        ${items}
      </nav>
      <a class="account" href="#" aria-label="Account and settings">
        <span class="avatar">${person.initials}</span>
        <span class="who"><span class="name">${person.name}</span><br><span class="badge ${person.role}">${person.title}</span></span>
      </a>
    </aside>`;
}

export function bottombar(menu, active, counts = {}) {
  return `<nav class="bottombar" aria-label="Main menu">
    ${[...menu.phone, 'more'].map((k) => {
      const [label, icon] = ITEM[k];
      const c = counts[k] ? `<span class="count num">${counts[k]}</span>` : '';
      return `<a href="#"${k === active ? ' aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${c}</a>`;
    }).join('\n    ')}
  </nav>`;
}

export const topbar = (bell) => `<header class="topbar">
        <label class="search">${ic('search')}<span>Search work, plans and people</span><kbd>Ctrl K</kbd></label>
        <span class="spacer"></span>
        <button class="icon-btn" aria-label="Chat">${ic('chat')}</button>
        <button class="icon-btn" aria-label="Notifications, ${bell} new">${ic('bell')}<span class="dot-count num">${bell}</span></button>
      </header>`;

export const mheader = (title, bell, back) => `<header class="m-header">
    ${back ? `<a class="icon-btn" href="#" aria-label="Back to ${back}">${ic('back')}</a>` : `<img src="${BRAND}/mark.svg" alt="HACA Team-Space">`}
    <span class="ttl">${title}</span>
    <button class="icon-btn" aria-label="Search">${ic('search')}</button>
    <button class="icon-btn" aria-label="Chat">${ic('chat')}</button>
    <button class="icon-btn" aria-label="Notifications, ${bell} new">${ic('bell')}<span class="dot-count num">${bell}</span></button>
  </header>`;

export function page({ dir = 'flat', title, body, note, menu, active, person, counts, bell, overlay = '', routeNote = '', back = '', phoneChrome = true, rail = false }) {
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
  ${mheader(title, bell, back)}
  <div class="app${rail ? ' rail' : ''}">
    ${sidebar(menu, active, person, counts)}
    <div class="main">
      ${topbar(bell)}
      <main class="content">
${body}
${routeNote ? `        <aside class="route-note"><b>Mockup note · routes</b> ${routeNote}</aside>` : ''}
      </main>
    </div>
  </div>
  ${phoneChrome ? bottombar(menu, active, counts) : ''}
  ${overlay}
  <!-- ${note || ''} -->
</body>
</html>
`;
}

// ── Shared content ───────────────────────────────────────────────────────────
export const cal = (k, name) => `<span class="cal ${k}">${name}</span>`;
export const CAL = { sm: cal('sm', 'SM'), sales: cal('sales', 'Sales'), ads: cal('ads', 'Ads'), am: cal('am', 'A&amp;M'), other: cal('other', 'Other') };
export const dot = '<span class="sep">·</span>';

export const KIND = {
  review: ['send', 'Review', 'Review'], plan_approval: ['calcheck', 'Plan approval', 'Open plan'],
  edit_request: ['edit', 'Edit request', 'Open request'], pause_request: ['pause', 'Pause request', 'Decide'],
  access_request: ['userplus', 'Access request', 'Open requests'], request_sent_back: ['edit', 'Sent back to you', 'Open plan'],
  unowned_step: ['userx', 'No owner', 'Open work'], overdue_step: ['alert', 'Overdue', 'Open work'], post_due: ['clock', 'Post due', 'Open work'],
};

export function attention(items, readOnly) {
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

export const TILES = (t) => `<div class="tiles">
          <button class="card tile"><span class="label">${ic('clock')}Due today</span><span class="value num">${t[0]}</span><span class="sub">steps</span></button>
          <button class="card tile"><span class="label">${ic('alert')}Overdue now</span><span class="value num alert">${t[1]}</span><span class="sub">steps past their due day</span></button>
          <button class="card tile"><span class="label">${ic('send')}Waiting for approval</span><span class="value num">${t[2]}</span><span class="sub">oldest 2 days</span></button>
          <button class="card tile"><span class="label">${ic('pause')}Blocked or paused</span><span class="value num">${t[3]}</span><span class="sub">steps</span></button>
          <button class="card tile"><span class="label">${ic('megaphone')}Posting today</span><span class="value num">${t[4]}</span><span class="sub">0 posted</span></button>
        </div>`;

export const STAGES = [
  ['Content', 45, [22, 9, 6, 3, 5]], ['Script', 44, [26, 6, 5, 3, 4]], ['Shoot', 17, [8, 4, 3, 1, 1]],
  ['Design', 3, [1, 1, 0, 1, 0]], ['Edit', 17, [7, 5, 1, 3, 1]], ['Post', 7, [3, 1, 0, 2, 1]],
];
export const board = () => `<section class="card" aria-labelledby="h-board">
          <div class="card-head"><h2 id="h-board">In progress</h2><span class="n num">133 steps</span><span class="end"><a class="btn btn-ghost" href="#">Open Work ${ic('arrow')}</a></span></div>
          <div class="stages">
            ${STAGES.map(([s, n, [p, w, c, b, o]]) => `<a class="stage" href="#"><div class="h">${s}<span class="num">${n}</span></div>
              <div class="bar" aria-hidden="true"><i style="width:${(p / n) * 100}%;background:var(--st-progress-fg)"></i><i style="width:${(w / n) * 100}%;background:#c79a3e"></i><i style="width:${(c / n) * 100}%;background:var(--st-changes-fg)"></i><i style="width:${(b / n) * 100}%;background:var(--coral)"></i></div>
              <div class="split"><span><b class="num">${p}</b> in progress · <b class="num">${w}</b> waiting</span><span><b class="num">${c}</b> changes · <b class="num">${b}</b> blocked</span>${o ? `<span class="overdue">${ic('clock')}<span class="num">${o}</span> overdue</span>` : '<span>None overdue</span>'}</div></a>`).join('\n            ')}
          </div>
        </section>`;

export const COMING = [
  ['Mon 28', 'Faculty spotlight: Dr. Anitha · Shoot', 'Vishnu Prasad · SM'],
  ['Mon 28', 'Admissions open 2027 · Post', 'Sara Menon · Ads'],
  ['Tue 29', 'Exam tips carousel · Design', 'Neha Suresh · SM'],
  ['Tue 29', 'Placement results 2026 · Edit', 'Riya Thomas · Sales'],
];
export const DONE = [
  ['Today', 'Student testimonial: Aswathy · Script', 'Anjali Krishnan · approved by Rahul Varma'],
  ['Today', 'New Year greeting · Design', 'Neha Suresh · approved by Fathima Rasheed'],
  ['Yest.', 'Open house invite · Post', 'Sara Menon · posted to Instagram'],
];
export const mini = (rows) => rows.map(([w, t, s]) => `<li><span class="when">${w}</span><span class="t"><b>${t}</b><span>${s}</span></span></li>`).join('\n              ');
export const sideCards = () => `<div class="stack">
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

export function dashboard({ subtitle, canPlan, readOnly, items, total, atLimit, tiles }) {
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

