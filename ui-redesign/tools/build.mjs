// Builds the static mockup HTML files. Node only, no dependencies, no build step for the mockups themselves:
// every generated file is plain HTML that links ../../design-system/tokens.css and ../mockup.css.
// Usage: node ui-redesign/tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

import { ic, MENUS, page, CAL, dot, dashboard, board, mini } from './lib.mjs';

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
