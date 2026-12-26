// Phase B · Batch 1: Calendar (month, plans, tracker), Plan grid (edit and review), plan row form,
// Work items, Work detail, Issues and blockers tab. Flat SaaS direction.
import { ic, MENUS, CAL, dot } from './lib.mjs';

export const PEOPLE = {
  creative_lead: { name: 'Rahul Varma', initials: 'RV', role: 'creative_lead', title: 'Creative Manager' },
  growth_lead: { name: 'Fathima Rasheed', initials: 'FR', role: 'growth_lead', title: 'Marketing Growth Manager' },
  sm_manager: { name: 'Sara Menon', initials: 'SM', role: 'sm_manager', title: 'SM Manager' },
  admin: { name: 'Arun Nair', initials: 'AN', role: 'admin', title: 'Admin' },
  creative_head: { name: 'Meera Pillai', initials: 'MP', role: 'creative_head', title: 'Marketing Head' },
  production_head: { name: 'Production Head', initials: 'PH', role: 'production_head', title: 'Production Head' },
  viewer: { name: 'Joseph Mathew', initials: 'JM', role: 'viewer', title: 'Viewer' },
  executive: { name: 'Anjali Krishnan', initials: 'AK', role: 'executive', title: 'Executive' },
};
MENUS.viewer = { desk: ['dashboard', 'calendar', 'published', 'work', 'reports'], phone: ['dashboard', 'calendar', 'work', 'reports'] };
MENUS.growth_lead = MENUS.creative_lead;
MENUS.production_head = MENUS.creative_head;

const chip = (tone, text) => `<span class="chip ${tone}">${text}</span>`;
const sel = (label, value, cls = '') => `<label class="field ${cls}"><span>${label}</span><span class="select">${value} ${ic('chevron')}</span></label>`;
const search = (ph, cls = '') => `<label class="field grow ${cls}"><span>Search</span><span class="input">${ic('search')}${ph}</span></label>`;
const av = (initials) => `<span class="avatar sm">${initials}</span>`;
const ini = (name) => name.split(' ').map((w) => w[0]).join('').slice(0, 2);
const owner = (name) => (name ? `<span class="owner">${av(ini(name))}${name}</span>` : '<span class="overdue">Needs owner</span>');

const calTabs = (active, plans = 3) => `<nav class="page-tabs" role="tablist" aria-label="Calendar views">
          <a href="#" role="tab" aria-selected="${active === 'month'}">${ic('calendar')}Month</a>
          <a href="#" role="tab" aria-selected="${active === 'plans'}">${ic('calcheck')}Plans and approval <span class="n">(${plans})</span></a>
          <a href="#" role="tab" aria-selected="${active === 'tracker'}">${ic('list')}Content flow tracker</a>
        </nav>`;

// ── 1. Calendar · month ─────────────────────────────────────────────────────
const EV = [
  ['Post', 'Open house invite', 'posted'], ['Edit', 'Admissions open 2027 reel', 'progress'], ['Script', 'Student testimonial: Aswathy', 'approved'],
  ['Shoot', 'Faculty spotlight: Dr. Anitha', 'waiting'], ['Design', 'Exam tips carousel', 'changes'], ['Content', 'Placement results 2026', 'not-started'],
  ['Post', 'New Year greeting', 'not-started'], ['Edit', 'Campus tour reel', 'blocked'], ['Design', 'Scholarship test poster', 'progress'],
  ['Script', 'Alumni story: Nikhil', 'waiting'], ['Content', 'Parent meet invite', 'approved'], ['Shoot', 'Lab walkthrough', 'progress'],
];
function monthGrid() {
  const cells = [];
  const days = [29, 30, ...Array.from({ length: 31 }, (_, i) => i + 1), 1, 2];
  days.forEach((d, i) => {
    const out = i < 2 || i > 32;
    const isToday = !out && d === 26;
    const n = out ? 2 : 3;
    const evs = Array.from({ length: n }, (_, k) => EV[(i * 5 + k * 7) % EV.length]);
    if (!out && d === 27) evs[0] = ['Edit', 'New Year greeting', 'blocked'];
    const more = out ? 0 : 4 + ((i * 7) % 13);
    cells.push(`<div class="day${out ? ' out' : ''}${isToday ? ' today' : ''}"><span class="d"${isToday ? ' aria-current="date"' : ''}>${d}</span>
              ${evs.map(([s, t, tone]) => `<a class="ev ${tone}" href="#"><b>${s}</b><span>${t}</span></a>`).join('')}
              ${more ? `<a class="more-link" href="#">${more} more</a>` : ''}</div>`);
  });
  return cells.join('\n            ');
}
const LEGEND = `<div class="legend" aria-label="Status colours">
          <span><i style="--st:var(--border-input)"></i>Not started</span><span><i style="--st:var(--st-progress-fg)"></i>In progress</span><span><i style="--st:#c79a3e"></i>Waiting for approval</span>
          <span><i style="--st:var(--st-changes-fg)"></i>Changes requested</span><span><i style="--st:var(--st-approved-fg)"></i>Approved</span><span><i style="--st:var(--coral)"></i>Blocked</span><span><i style="--st:var(--ink)"></i>Posted</span>
        </div>`;
const agendaRow = (s, t, c, who, tone, label) => `<li class="row"><div class="body"><a class="title" href="#">${t} · ${s}</a><div class="line">${c}${dot}<span>${who}</span></div></div><span class="end">${chip(tone, label)}</span></li>`;
const AGENDA = `<div class="agenda m-only">
          <div class="daygrp"><h3 class="today">Today · Sat 26 Dec</h3><div class="card"><ul class="rows">
            ${agendaRow('Edit', 'Admissions open 2027 reel', CAL.ads, 'Riya Thomas', 'waiting', 'Waiting for approval')}
            ${agendaRow('Script', 'Alumni story: Nikhil', CAL.sm, 'Nikhil Das', 'progress', 'In progress')}
            ${agendaRow('Post', 'Open house invite', CAL.am, 'Sara Menon', 'posted', 'Posted')}
          </ul></div></div>
          <div class="daygrp"><h3>Sun 27 Dec</h3><div class="card"><ul class="rows">
            ${agendaRow('Edit', 'New Year greeting', CAL.sm, 'Kiran Babu', 'blocked', 'Blocked')}
            ${agendaRow('Design', 'Exam tips carousel', CAL.sm, 'Neha Suresh', 'changes', 'Changes requested')}
          </ul></div></div>
          <div class="daygrp"><h3>Mon 28 Dec</h3><div class="card"><ul class="rows">
            ${agendaRow('Shoot', 'Faculty spotlight: Dr. Anitha', CAL.sm, 'Vishnu Prasad', 'not-started', 'Not started')}
            ${agendaRow('Post', 'Admissions open 2027', CAL.ads, 'Sara Menon', 'not-started', 'Not started')}
          </ul></div></div>
          <a class="btn btn-secondary" style="width:100%" href="#">Show the next 7 days</a>
        </div>`;
const calendarMonth = () => `        <div class="page-head">
          <div><h1>Calendar</h1><p>Deadlines and publish dates across the five calendars.</p></div>
          <div class="toolbar"><a class="btn btn-primary" href="#">${ic('plus')}Add individual work</a></div>
        </div>
        ${calTabs('month')}
        <div class="filters">
          ${sel('Calendar', 'All calendars')}${sel('Status', 'All statuses')}${sel('Owner', 'Everyone')}${sel('Department', 'All departments', 'hide-phone')}
        </div>
        <div class="cal-head hide-phone">
          <a class="btn btn-secondary" href="#" aria-label="Previous month">${ic('back')}</a><a class="btn btn-secondary" href="#">Today</a><a class="btn btn-secondary" href="#" aria-label="Next month">${ic('right')}</a>
          <h2>December 2026</h2>
          <span class="end"><span class="seg" role="group" aria-label="View"><a href="#" aria-pressed="true">Month</a><a href="#">Week</a><a href="#">List</a><a href="#">Custom</a></span></span>
        </div>
        <div class="month-wrap">
          <div class="month" role="grid" aria-label="December 2026">
            ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="dow" role="columnheader">${d}</div>`).join('')}
            ${monthGrid()}
          </div>
          ${LEGEND}
        </div>
        ${AGENDA}`;

// ── 2. Calendar · plans ─────────────────────────────────────────────────────
const PLANS = [
  ['SM Calendar · January 2027', CAL.sm, 'Jan 2027', 41, 'waiting', 'Submitted for review', [0, 41, 0], '26 Dec, 10:40'],
  ['Ads Calendar · January 2027', CAL.ads, 'Jan 2027', 18, 'changes', 'Changes requested', [15, 0, 3], '25 Dec, 17:05'],
  ['Sales Calendar · January 2027', CAL.sales, 'Jan 2027', 12, 'not-started', 'Draft', [0, 0, 0], '24 Dec, 12:20'],
  ['Academics &amp; Management Calendar · January 2027', CAL.am, 'Jan 2027', 9, 'waiting', 'Submitted for review', [4, 5, 0], '24 Dec, 09:15'],
  ['SM Calendar · December 2026', CAL.sm, 'Dec 2026', 58, 'approved', 'Approved', [58, 0, 0], '30 Nov, 16:45'],
  ['Individual work · Faculty spotlight: Dr. Anitha', CAL.sm, '28 Dec', 1, 'approved', 'Approved', [1, 0, 0], '22 Dec, 11:00'],
];
const meter = ([a, w, b], n) => `<span class="meter" style="width:80px" aria-label="${a} approved, ${w} waiting, ${b} sent back"><i style="width:${(a / n) * 100}%;background:var(--st-approved-fg)"></i><i style="width:${(w / n) * 100}%;background:#c79a3e"></i><i style="width:${(b / n) * 100}%;background:var(--st-changes-fg)"></i></span>`;
const calendarPlans = () => `        <div class="page-head">
          <div><h1>Calendar</h1><p>Monthly plans and individual work, from draft to approved.</p></div>
          <div class="toolbar"><a class="btn btn-secondary" href="#">${ic('plus')}Add individual work</a><a class="btn btn-primary" href="#">${ic('plus')}New plan</a></div>
        </div>
        ${calTabs('plans')}
        <div class="filters">
          <div class="chiprow" role="group" aria-label="Plan status">
            <a class="fchip" aria-pressed="true" href="#">All <span class="n">6</span></a><a class="fchip" href="#">Draft <span class="n">1</span></a><a class="fchip" href="#">Submitted for review <span class="n">2</span></a><a class="fchip" href="#">Changes requested <span class="n">1</span></a><a class="fchip" href="#">Approved <span class="n">2</span></a>
          </div>
          <span class="grow"></span>${sel('Calendar', 'All calendars', 'hide-phone')}
        </div>
        <section class="card table-wrap"><table class="table">
          <thead><tr><th>Plan</th><th>Calendar</th><th>Period</th><th style="text-align:right">Rows</th><th>Status</th><th>Approval</th><th>Updated</th><th><span class="sr">Actions</span></th></tr></thead>
          <tbody>
            ${PLANS.map(([t, c, m, n, tone, st, split, up]) => `<tr><td class="t"><a href="#">${t}</a></td><td>${c}</td><td>${m}</td><td class="num" style="text-align:right">${n}</td><td>${chip(tone, st)}</td><td><span style="display:inline-flex;align-items:center;gap:8px">${meter(split, n)}<span class="meta num">${split[0]}/${n}</span></span></td><td class="num" style="color:var(--text-2)">${up}</td><td style="text-align:right"><a class="btn btn-ghost" href="#">Open ${ic('arrow')}</a></td></tr>`).join('\n            ')}
          </tbody></table>
          <div class="pager"><span>6 plans</span></div>
        </section>
        <div class="m-rows m-only">
          ${PLANS.map(([t, c, m, n, tone, st, split]) => `<a class="card" href="#" style="padding:var(--s-4);display:flex;flex-direction:column;gap:var(--s-2)"><b style="color:var(--ink);font-weight:600">${t}</b><span class="line" style="display:flex;gap:8px;color:var(--text-2);flex-wrap:wrap">${c}${dot}<span class="num">${n} rows</span>${dot}<span class="num">${split[0]} approved</span></span><span>${chip(tone, st)}</span></a>`).join('\n          ')}
        </div>`;

// ── 3. Calendar · content flow tracker ──────────────────────────────────────
const TR = [
  ['Admissions open 2027 reel', CAL.ads, '31 Dec', [['approved', 'Anjali Krishnan'], ['approved', 'Vishnu Prasad'], null, ['waiting', 'Riya Thomas'], ['locked', 'Sara Menon']]],
  ['New Year greeting', CAL.sm, '1 Jan', [['approved', 'Nikhil Das'], null, ['approved', 'Neha Suresh'], ['blocked', 'Kiran Babu'], ['locked', 'Sara Menon']]],
  ['Faculty spotlight: Dr. Anitha', CAL.sm, '2 Jan', [['approved', 'Anjali Krishnan'], ['not-started', 'Vishnu Prasad'], null, ['locked', 'Riya Thomas'], ['locked', 'Sara Menon']]],
  ['Exam tips carousel', CAL.sm, '2 Jan', [['approved', 'Nikhil Das'], null, ['changes', 'Neha Suresh'], null, ['locked', 'Sara Menon']]],
  ['Placement results 2026', CAL.sales, '3 Jan', [['progress', 'Anjali Krishnan'], null, ['locked', 'Neha Suresh'], null, ['locked', 'Sara Menon']]],
  ['Open house invite', CAL.am, '26 Dec', [['approved', 'Nikhil Das'], null, ['approved', 'Neha Suresh'], null, ['posted', 'Sara Menon']]],
  ['Campus tour reel', CAL.ads, '4 Jan', [['approved', 'Anjali Krishnan'], ['progress', 'Aditya Menon'], null, ['locked', null], ['locked', 'Sara Menon']]],
  ['Scholarship test poster', CAL.sales, '5 Jan', [['waiting', 'Nikhil Das'], null, ['locked', 'Neha Suresh'], null, ['locked', 'Sara Menon']]],
];
const TONE_LABEL = { approved: 'Approved', waiting: 'Waiting', progress: 'In progress', changes: 'Changes', blocked: 'Blocked', locked: 'Locked', 'not-started': 'Not started', posted: 'Posted' };
const stepCell = (s) => (s ? `<div style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:6px 0">${chip(s[0], TONE_LABEL[s[0]])}<span class="meta">${s[1] || '<span class="overdue">Needs owner</span>'}</span></div>` : '<span class="meta">Not needed</span>');
const calendarTracker = () => `        <div class="page-head">
          <div><h1>Calendar</h1><p>Where every work item is, step by step.</p></div>
        </div>
        ${calTabs('tracker')}
        <div class="filters">
          ${search('Topic or owner')}${sel('Calendar', 'All calendars')}${sel('Show', 'Not yet published')}${sel('Sort by', 'Publish date, soonest', 'hide-phone')}
        </div>
        <section class="card table-wrap"><table class="table">
          <thead><tr><th>Work</th><th>Publish</th><th>Script / Content</th><th>Shoot</th><th>Design</th><th>Edit</th><th>Post</th></tr></thead>
          <tbody>
            ${TR.map(([t, c, d, steps]) => `<tr><td><a href="#" style="font-weight:600;color:var(--ink)">${t}</a><div class="meta">${c}</div></td><td class="num">${d}</td>${steps.map((s) => `<td>${stepCell(s)}</td>`).join('')}</tr>`).join('\n            ')}
          </tbody></table>
          <div class="pager"><span>Showing 1-25 of 214 not yet published</span><span style="display:flex;gap:8px"><a class="btn btn-secondary" href="#" aria-label="Previous page">${ic('back')}</a><a class="btn btn-secondary" href="#" aria-label="Next page">${ic('right')}</a></span></div>
        </section>
        <div class="m-rows m-only">
          ${TR.slice(0, 5).map(([t, c, d, steps]) => `<a class="card" href="#" style="padding:var(--s-4);display:flex;flex-direction:column;gap:var(--s-2)"><b style="color:var(--ink);font-weight:600">${t}</b><span style="display:flex;gap:8px;color:var(--text-2)">${c}${dot}<span>Publish ${d}</span></span><span style="display:flex;flex-wrap:wrap;gap:6px">${steps.map((s, i) => (s ? chip(s[0], `${['Script', 'Shoot', 'Design', 'Edit', 'Post'][i]}: ${TONE_LABEL[s[0]]}`) : '')).join('')}</span></a>`).join('\n          ')}
          <a class="btn btn-secondary" href="#">Load 25 more</a>
        </div>`;

// ── 4. Plan grid · edit ─────────────────────────────────────────────────────
const ROWS = [
  ['Fri 1 Jan', 'New Year greeting', 'Static Post', 'Content · Design · Post', ['Nikhil Das', '29 Dec'], null, ['Neha Suresh', '30 Dec'], null, 'Sara Menon', ''],
  ['Sat 2 Jan', 'Faculty spotlight: Dr. Anitha', 'Reel', 'Script · Shoot · Edit · Post', ['Anjali Krishnan', '28 Dec'], ['Vishnu Prasad', '30 Dec'], null, ['Riya Thomas', '1 Jan'], 'Sara Menon', 'Shoot in the physics lab'],
  ['Sat 2 Jan', 'Exam tips carousel', 'Carousel Post', 'Content · Design · Post', ['Nikhil Das', '29 Dec'], null, ['Neha Suresh', '31 Dec'], null, 'Sara Menon', ''],
  ['Mon 4 Jan', 'Campus tour reel', 'Reel', 'Script · Shoot · Edit · Post', ['Anjali Krishnan', '30 Dec'], ['', '1 Jan'], null, ['Riya Thomas', '3 Jan'], 'Sara Menon', 'Drone shots if weather allows'],
  ['Tue 5 Jan', 'Student testimonial: Aswathy', 'Reel', 'Script · Shoot · Edit · Post', ['Anjali Krishnan', '31 Dec'], ['Aditya Menon', '2 Jan'], null, ['Kiran Babu', '4 Jan'], 'Sara Menon', ''],
  ['Wed 6 Jan', 'Scholarship test poster', 'Static Post', 'Content · Design · Post', ['Nikhil Das', '2 Jan'], null, ['Neha Suresh', '4 Jan'], null, 'Sara Menon', 'Use the 2027 logo lockup'],
  ['Thu 7 Jan', 'Alumni story: Nikhil', 'Reel', 'Script · Shoot · Edit · Post', ['Anjali Krishnan', '2 Jan'], ['Vishnu Prasad', '4 Jan'], null, ['Riya Thomas', '6 Jan'], 'Sara Menon', ''],
  ['Fri 8 Jan', 'Parent meet invite', 'Static Post', 'Content · Design · Post', ['Nikhil Das', '4 Jan'], null, ['', '6 Jan'], null, 'Sara Menon', ''],
  ['Sat 9 Jan', 'Lab walkthrough', 'Reel', 'Script · Shoot · Edit · Post', ['Anjali Krishnan', '5 Jan'], ['Aditya Menon', '7 Jan'], null, ['Kiran Babu', '8 Jan'], 'Sara Menon', ''],
];
const ownCell = (v) => (v === null ? '<td class="na">Not needed</td><td class="na">—</td>' : v[0] ? `<td>${owner(v[0])}</td><td class="num">${v[1]}</td>` : `<td class="problem">${ic('alert')} Choose an owner</td><td class="num">${v[1]}</td>`);
const planHead = (status, tone, primary) => `        <nav class="crumbs"><a href="#">${ic('back')}Plans</a></nav>
        <div class="page-head">
          <div><h1>SM Calendar · January 2027</h1><div class="chips">${chip(tone, status)}<span class="badge viewer">SM-2027-01</span><span class="meta" style="align-self:center">41 rows · by Sara Menon</span></div></div>
          <div class="toolbar">${primary}</div>
        </div>`;
const planGrid = ({ selected = false } = {}) => `${planHead('Draft', 'not-started', `<span class="seg hide-phone" role="group" aria-label="Layout"><a href="#" aria-pressed="true">${ic('grid')}Grid</a><a href="#">${ic('list')}Review list</a></span><a class="btn btn-secondary hide-phone" href="#">${ic('upload')}Import from Excel</a><a class="btn btn-ghost hide-phone" href="#">${ic('download')}Template</a><a class="btn btn-primary" href="#">${ic('send')}Submit for review</a>`)}
        <div class="statusbar"><span class="num">41 rows</span><span class="err-count">${ic('alert')}2 rows need an owner</span><span class="meta">Saved 1 min ago</span><span class="grow" style="flex:1"></span><a class="btn btn-ghost hide-phone" href="#">${ic('plus')}Add row</a><a class="btn btn-ghost hide-phone" href="#">Paste from Excel</a></div>
        <div class="gridwrap">
          <table class="dgrid" aria-label="Plan grid for SM Calendar, January 2027">
            <thead>
              <tr class="groups"><th class="stick" rowspan="2"><span class="chk" aria-label="Select all"></span></th><th class="stick2" colspan="2">Plan</th><th colspan="2"></th><th colspan="2">Script / Content</th><th colspan="2">Shoot</th><th colspan="2">Design</th><th colspan="2">Edit</th><th>Posting</th><th>Details</th></tr>
              <tr class="cols"><th class="stick2">Posting date</th><th>Topic</th><th>Type</th><th>Workflow</th><th>Owner</th><th>Deadline</th><th>Owner</th><th>Deadline</th><th>Owner</th><th>Deadline</th><th>Owner</th><th>Deadline</th><th>Owner</th><th>Remarks</th></tr>
            </thead>
            <tbody>
              ${ROWS.map((r, i) => `<tr${selected && i === 3 ? ' class="sel"' : ''}><td class="stick"><span class="chk${selected && i === 3 ? ' on' : ''}"></span></td><td class="stick2 num">${r[0]}</td><td class="topic">${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td>${ownCell(r[4])}${ownCell(r[5])}${ownCell(r[6])}${ownCell(r[7])}<td>${owner(r[8])}</td><td class="${r[9] ? '' : 'na'}">${r[9] || '—'}</td></tr>`).join('\n              ')}
            </tbody>
          </table>
        </div>
        <div class="m-rows m-only">
          ${ROWS.slice(0, 5).map((r) => {
            const miss = [r[4], r[5], r[6], r[7]].some((v) => v && !v[0]);
            const team = [['Script', r[4]], ['Shoot', r[5]], ['Design', r[6]], ['Edit', r[7]]].filter(([, v]) => v).map(([s, v]) => `${s}: ${v[0] || '—'}`).join(' · ');
            return `<div class="card" style="padding:var(--s-4);display:flex;flex-direction:column;gap:var(--s-2)"><span class="meta">${r[0]} · ${r[2]}</span><b style="color:var(--ink);font-weight:600">${r[1]}</b><span style="color:var(--text-2)">${team} · Post: ${r[8]}</span>${miss ? `<span class="overdue">${ic('alert')}Choose an owner</span>` : ''}<a class="btn btn-secondary" href="#">Edit row</a></div>`;
          }).join('\n          ')}
          <a class="btn btn-secondary" href="#">${ic('plus')}Add row</a>
          <p class="meta">Importing from Excel and the full grid are on desktop.</p>
        </div>`;

// ── 5. Plan grid · review (approver) ────────────────────────────────────────
const reviewRow = (r, i, checked) => `<li class="row"><span class="chk${checked ? ' on' : ''}" aria-label="Select ${r[1]}"></span><div class="body"><a class="title" href="#">${r[1]}</a><div class="line"><span class="num">${r[0]}</span>${dot}<span>${r[2]}</span>${dot}<span>${r[3]}</span></div><div class="line" style="margin-top:4px"><span class="meta">${[['Script', r[4]], ['Shoot', r[5]], ['Design', r[6]], ['Edit', r[7]]].filter(([, v]) => v).map(([s, v]) => `${s}: ${v[0] || 'no owner'}, ${v[1]}`).join(' · ')} · Post: ${r[8]}</span></div></div><span class="end"><a class="btn btn-ghost" href="#">Request changes</a><a class="btn btn-secondary" href="#">${ic('check')}Approve</a></span></li>`;
const planReview = () => `${planHead('Submitted for review', 'waiting', '<a class="btn btn-primary" href="#">Approve whole plan</a>')}
        <section class="card" style="margin-bottom:var(--s-4)"><div style="padding:var(--s-4) var(--s-5);display:flex;flex-direction:column;gap:var(--s-2)">
          <div class="meter" aria-label="0 approved, 38 waiting, 3 sent back"><i style="width:0%;background:var(--st-approved-fg)"></i><i style="width:92.7%;background:#c79a3e"></i><i style="width:7.3%;background:var(--st-changes-fg)"></i></div>
          <span style="color:var(--text-2)"><b class="num" style="color:var(--ink)">38</b> waiting · <b class="num" style="color:var(--ink)">3</b> sent back · <b class="num" style="color:var(--ink)">0</b> approved. Approve rows, or send them back with a reason. Tick several to decide them together.</span>
        </div></section>
        <section class="card">
          <div class="tabs" role="tablist"><a aria-selected="true" href="#">Waiting <span class="n">(38)</span></a><a href="#">Sent back <span class="n">(3)</span></a><a href="#">Approved <span class="n">(0)</span></a><a href="#">All <span class="n">(41)</span></a></div>
          <div class="card-body">
            <div class="bulkbar" style="margin-top:var(--s-3)"><span class="num">2 selected</span><span class="sp"></span><a class="btn btn-secondary" href="#">Request changes</a><a class="btn btn-primary" href="#">Approve 2 rows</a></div>
            <ul class="rows">
              ${ROWS.slice(0, 6).map((r, i) => reviewRow(r, i, i === 1 || i === 2)).join('\n              ')}
            </ul>
          </div>
        </section>`;

// ── 6. Plan row form (modal over the grid) ──────────────────────────────────
const rowModal = `<div class="scrim">
    <div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="m-title">
      <header><div><h2 id="m-title">Edit row 4 · Campus tour reel</h2><p>SM Calendar · January 2027 · Draft</p></div><button class="icon-btn" aria-label="Close">${ic('x')}</button></header>
      <div class="mbody">
        <div class="alert-box danger" role="alert">${ic('alert')}<p>Choose an owner for Shoot before you submit the plan.</p></div>
        <div class="fgrid">
          <label class="field"><span>Posting date <span class="req">*</span></span><span class="input filled">${ic('calendar')}Mon 4 Jan 2027</span></label>
          <label class="field"><span>Type <span class="req">*</span></span><span class="select">Reel ${ic('chevron')}</span></label>
          <label class="field full"><span>Topic <span class="req">*</span></span><span class="input filled">Campus tour reel</span></label>
          <label class="field full"><span>Brief</span><span class="textarea">A 45-second walk from the main gate to the new library. Show the labs, the canteen and the sports ground. End on the admissions banner.</span><span class="help">What the team should make. The approver reads this.</span></label>
        </div>
        <div class="fieldset" role="group" aria-labelledby="wf">
          <span class="lg" id="wf">Workflow and team</span>
          <span class="help meta">Reel default: Script, Shoot, Edit, Post. Deadlines are set automatically from the posting date; change any of them here.</span>
          <div class="steprow"><span class="sname">${ic('file')}Script</span><span class="select">Anjali Krishnan · Writer ${ic('chevron')}</span><span class="input filled">${ic('calendar')}Wed 30 Dec</span></div>
          <div class="steprow"><span class="sname">${ic('camera')}Shoot</span><label class="field"><span class="select error">Choose an owner ${ic('chevron')}</span><span class="err">${ic('alert')}Shoot needs an owner</span></label><span class="input filled">${ic('calendar')}Fri 1 Jan</span></div>
          <div class="steprow"><span class="sname">${ic('scissors')}Edit</span><span class="select">Riya Thomas · Video Editor ${ic('chevron')}</span><span class="input filled">${ic('calendar')}Sun 3 Jan</span></div>
          <div class="steprow"><span class="sname">${ic('send')}Post</span><span class="select">Sara Menon · SM Manager ${ic('chevron')}</span><span class="input filled">On posting date</span></div>
          <a class="btn btn-ghost" href="#" style="align-self:flex-start">${ic('plus')}Add a Design step</a>
        </div>
        <div class="fgrid">
          <label class="field"><span>Content link</span><span class="input">https://drive.google.com/…</span></label>
          <label class="field"><span>Remarks</span><span class="input filled">Drone shots if weather allows</span></label>
        </div>
        <a class="btn btn-danger m-only" href="#">Delete row</a>
      </div>
      <footer><a class="btn btn-danger lead" href="#">Delete row</a><a class="btn btn-secondary" href="#">Cancel</a><a class="btn btn-primary" href="#">Save row</a></footer>
    </div>
  </div>`;

// ── 7. Work items ───────────────────────────────────────────────────────────
const WORK = [
  ['Admissions open 2027 reel · Edit', 'Riya Thomas', 'Video Editor', CAL.ads, '29 Dec', 'waiting', 'Waiting for approval', ''],
  ['New Year greeting · Edit', 'Kiran Babu', 'Video Editor', CAL.sm, '26 Dec', 'blocked', 'Blocked', '1 day overdue'],
  ['Faculty spotlight: Dr. Anitha · Shoot', 'Vishnu Prasad', 'Cinematographer', CAL.sm, '28 Dec', 'not-started', 'Not started', ''],
  ['Exam tips carousel · Design', 'Neha Suresh', 'Graphic Designer', CAL.sm, '28 Dec', 'changes', 'Changes requested', ''],
  ['Placement results 2026 · Content', 'Anjali Krishnan', 'Writer', CAL.sales, '29 Dec', 'progress', 'In progress', ''],
  ['Campus tour reel · Shoot', 'Aditya Menon', 'Cinematographer', CAL.ads, '30 Dec', 'progress', 'In progress', ''],
  ['Scholarship test poster · Content', 'Nikhil Das', 'Writer', CAL.sales, '30 Dec', 'waiting', 'Waiting for approval', ''],
  ['Alumni story: Nikhil · Script', 'Anjali Krishnan', 'Writer', CAL.sm, '31 Dec', 'not-started', 'Not started', ''],
  ['Open house invite · Post', 'Sara Menon', 'Social Media Manager', CAL.am, '26 Dec', 'posted', 'Posted', ''],
];
const workTabs = (active) => `<nav class="page-tabs" role="tablist" aria-label="Work views">
          <a href="#" role="tab" aria-selected="${active === 'all'}">${ic('film')}All work <span class="n">(1,422)</span></a>
          <a href="#" role="tab" aria-selected="${active === 'issues'}">${ic('alert')}Issues and blockers <span class="n">(9)</span></a>
        </nav>`;
const workItems = () => `        <div class="page-head">
          <div><h1>Work</h1><p>Every step of every work item.</p></div>
          <div class="toolbar"><span class="seg" role="group" aria-label="Layout"><a href="#" aria-pressed="true">${ic('list')}Table</a><a href="#">${ic('grid')}Cards</a></span></div>
        </div>
        ${workTabs('all')}
        <div class="filters">
          ${search('Topic or owner, then press Enter', 'full')}${sel('Status', 'Open steps')}${sel('Work type', 'All types')}${sel('Calendar', 'All calendars', 'hide-phone')}
        </div>
        <div class="filters"><div class="chiprow" role="group" aria-label="Show"><a class="fchip" aria-pressed="true" href="#">All open <span class="n">133</span></a><a class="fchip" href="#">Overdue <span class="n">4</span></a><a class="fchip" href="#">Blocked <span class="n">9</span></a><a class="fchip" href="#">Done late <span class="n">162</span></a></div></div>
        <section class="card table-wrap"><table class="table">
          <thead><tr><th>Work · step</th><th>Owner</th><th>Calendar</th><th>Deadline ${ic('chevron')}</th><th>Status</th><th><span class="sr">Open</span></th></tr></thead>
          <tbody>
            ${WORK.map(([t, o, jr, c, d, tone, st, late]) => `<tr><td class="t"><a href="#">${t}</a></td><td><span class="owner">${av(ini(o))}<span>${o}<br><span class="meta">${jr}</span></span></span></td><td>${c}</td><td class="num">${d}${late ? `<br><span class="overdue" style="font-size:12px">${ic('clock')}${late}</span>` : ''}</td><td>${chip(tone, st)}</td><td style="text-align:right"><a class="btn btn-ghost" href="#" aria-label="Open ${t}">${ic('arrow')}</a></td></tr>`).join('\n            ')}
          </tbody></table>
          <div class="pager"><span>Showing 1-25 of 133 open steps · sorted by deadline, soonest first</span><span style="display:flex;gap:8px"><a class="btn btn-secondary" href="#" aria-label="Previous page">${ic('back')}</a><a class="btn btn-secondary" href="#" aria-label="Next page">${ic('right')}</a></span></div>
        </section>
        <div class="m-rows m-only">
          ${WORK.slice(0, 6).map(([t, o, , c, d, tone, st, late]) => `<a class="card" href="#" style="padding:var(--s-4);display:flex;flex-direction:column;gap:var(--s-2)"><b style="color:var(--ink);font-weight:600">${t}</b><span style="display:flex;gap:8px;color:var(--text-2);flex-wrap:wrap">${c}${dot}<span>${o}</span></span><span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${chip(tone, st)}<span class="meta">Due ${d}</span>${late ? `<span class="overdue">${ic('clock')}${late}</span>` : ''}</span></a>`).join('\n          ')}
          <a class="btn btn-secondary" href="#">Load 25 more</a>
        </div>`;

// ── 8. Work detail ──────────────────────────────────────────────────────────
const STEPS = [
  ['Script', 'file', 'approved', 'Approved', 'Anjali Krishnan', 'Writer', [['Started', '21 Dec, 11:30'], ['Submitted', '24 Dec, 14:30'], ['Approved', '24 Dec, 17:30'], ['Deadline', '23 Dec']]],
  ['Shoot', 'camera', 'approved', 'Approved', 'Vishnu Prasad', 'Cinematographer', [['Started', '24 Dec, 11:30'], ['Submitted', '26 Dec, 14:30'], ['Approved', '26 Dec, 17:30'], ['Deadline', '26 Dec']]],
  ['Edit', 'scissors', 'waiting', 'Waiting for approval', 'Riya Thomas', 'Video Editor', [['Started', '26 Dec, 11:30'], ['Submitted', '26 Dec, 16:10'], ['Approved', '—'], ['Deadline', '29 Dec']]],
  ['Post', 'send', 'locked', 'Locked', 'Sara Menon', 'Social Media Manager', [['Started', '—'], ['Posted', '—'], ['Publish', '31 Dec']]],
];
const workDetail = () => `        <nav class="crumbs"><a href="#">${ic('back')}Work</a></nav>
        <div class="page-head">
          <div><h1>Admissions open 2027 reel · Edit</h1><div class="chips">${chip('waiting', 'Waiting for approval')}<span class="badge viewer">Reel</span>${CAL.ads}<span class="meta" style="align-self:center">Normal priority</span></div></div>
          <div class="toolbar"><a class="btn btn-ghost" href="#">${ic('edit')}Edit details</a><a class="btn btn-secondary" href="#">Request rework</a><a class="btn btn-primary" href="#">${ic('check')}Approve deliverable</a></div>
        </div>
        <div class="stack">
          <section class="card" aria-labelledby="h-flow">
            <div class="card-head"><h2 id="h-flow">Workflow</h2><span class="n num">2 of 4 steps done</span><span class="end meta num">Started 21 Dec · Publish 31 Dec</span></div>
            <div class="flow">
              ${STEPS.map(([n, icon, tone, st, who, jr, facts], i) => `<div class="st${i === 2 ? ' current' : ''}"${i === 2 ? ' aria-current="step"' : ''}><div class="top"><span class="name">${ic(icon)}${i + 1}. ${n}</span>${chip(tone, st)}</div><div class="who">${av(ini(who))}<span>${who}<br><span class="meta">${jr}</span></span></div><dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`).join('\n              ')}
            </div>
          </section>
          <div class="grid-side">
            <section class="card">
              <div class="tabs" role="tablist"><a aria-selected="true" href="#">Details</a><a href="#">Links and files <span class="n">(4)</span></a><a href="#">History <span class="n">(11)</span></a></div>
              <div class="card-body">
                <p class="section-label">Output to review</p>
                <div class="linkrow"><span class="kind" style="width:32px;height:32px;display:grid;place-items:center;border:1px solid var(--border);border-radius:8px">${ic('film')}</span><span class="t"><b>Admissions reel · final cut v2</b><span>Google Drive · submitted by Riya Thomas, 26 Dec 16:10</span></span><a class="btn btn-secondary" href="#">${ic('external')}Open</a></div>
                <p class="section-label">From earlier steps</p>
                <div class="linkrow"><span class="t"><b>Script</b><span>Anjali Krishnan · approved version 1 · Google Docs</span></span><a class="btn btn-ghost" href="#">${ic('external')}Open</a></div>
                <div class="linkrow"><span class="t"><b>Shoot</b><span>Vishnu Prasad · approved version 1 · Google Drive folder</span></span><a class="btn btn-ghost" href="#">${ic('external')}Open</a></div>
                <p class="section-label">Brief</p>
                <p class="prose">A 30-second reel announcing that admissions for 2027 are open. Open on students arriving at the main gate, cut to three quick classroom moments, and end on the admissions banner with the website and the phone number.</p>
                <p class="section-label">Reference</p>
                <p class="meta">No reference link added.</p>
              </div>
            </section>
            <div class="stack">
              <section class="card"><div class="card-head"><h2>Owner</h2></div>
                <div style="padding:var(--s-4) var(--s-5);display:flex;gap:var(--s-3);align-items:center">${'<span class="avatar">RT</span>'}<span><b style="color:var(--ink)">Riya Thomas</b><br><span class="meta">Video Editor · riya.thomas@haca.example</span></span></div>
              </section>
              <section class="card"><div class="card-head"><h2>Timetable</h2></div>
                <dl class="kv"><dt>Deadline</dt><dd>29 Dec</dd><dt>Publish date</dt><dd>31 Dec</dd><dt>Revisions</dt><dd class="num">0</dd></dl>
              </section>
            </div>
          </div>
        </div>`;

// ── 9. Work · Issues and blockers tab ───────────────────────────────────────
const BLOCKERS = [
  ['New Year greeting · Edit', CAL.sm, 'Kiran Babu', 'Missing source files', 'The Shoot folder has no audio track. Waiting on Vishnu.', '2 days', true],
  ['Exam tips carousel · Design', CAL.sm, 'Neha Suresh', 'Waiting on information', 'Final exam dates not confirmed by academics.', '1 day', false],
  ['Campus tour reel · Shoot', CAL.ads, 'Aditya Menon', 'Location not available', 'Library closed for stock-taking until 29 Dec.', '3 days', true],
  ['Parent meet invite · Content', CAL.am, 'Nikhil Das', 'Waiting on approval outside the team', 'Principal to confirm the meeting date.', '5 h', false],
];
const workIssues = () => `        <div class="page-head">
          <div><h1>Work</h1><p>Blocked steps and repeated revisions, so they get unblocked before publish dates slip.</p></div>
          <div class="toolbar"><a class="btn btn-ghost" href="#">${ic('chat')}Feedback threads</a><a class="btn btn-primary" href="#">${ic('alert')}Report a blocker</a></div>
        </div>
        ${workTabs('issues')}
        <div class="tiles t4" style="margin-bottom:var(--s-6)">
          <button class="card tile"><span class="label">${ic('pause')}Active blockers</span><span class="value num">9</span><span class="sub">steps</span></button>
          <button class="card tile"><span class="label">${ic('clock')}Blocked over 48&nbsp;h</span><span class="value num">3</span><span class="sub">steps</span></button>
          <button class="card tile"><span class="label">${ic('flag')}Revision flags</span><span class="value num">2</span><span class="sub">repeated changes</span></button>
          <button class="card tile"><span class="label">${ic('alert')}Unclassified over 48&nbsp;h</span><span class="value num">1</span><span class="sub">needs a root cause</span></button>
        </div>
        <section class="card">
          <div class="tabs" role="tablist"><a aria-selected="true" href="#">Active blockers <span class="n">(9)</span></a><a href="#">Revision flags <span class="n">(2)</span></a></div>
          <div class="card-body">
            <div class="filters" style="margin:var(--s-3) 0 0">${search('Title or owner')}${sel('Reason', 'All reasons')}</div>
            <ul class="rows">
              ${BLOCKERS.map(([t, c, o, r, d, since, long]) => `<li class="row"><span class="kind">${ic('pause')}</span><div class="body"><a class="title" href="#">${t}</a><div class="line">${c}${dot}<span>${o}</span>${dot}<b>${r}</b></div><div class="line"><span>${d}</span></div></div><span class="end"><span class="${long ? 'overdue' : 'meta'}" style="display:inline-flex;gap:4px;align-items:center;white-space:nowrap">${ic('clock')}Blocked ${since}</span><a class="btn btn-ghost" href="#">Resolve ${ic('arrow')}</a></span></li>`).join('\n              ')}
            </ul>
          </div>
          <div class="pager"><span>Showing 4 of 9 · longest blocked first</span><a class="btn btn-ghost" href="#">Show all 9</a></div>
        </section>`;

// ── Page list ───────────────────────────────────────────────────────────────
export const BATCH1 = [
  { file: 'sm_manager-calendar-month', role: 'sm_manager', active: 'calendar', title: 'Calendar', bell: 4, counts: { review: 2 }, body: calendarMonth, old: 'admin_calendar',
    note: 'Seen by every role with the Calendar (all 8). Add individual work: roles with calendar.plan (SM Manager) and Admin; hidden for read-only roles. Phone: an agenda that starts today and loads 7 days at a time, replacing the 160,648 px month list.' },
  { file: 'sm_manager-calendar-plans', role: 'sm_manager', active: 'calendar', title: 'Calendar', bell: 4, counts: { review: 2 }, body: calendarPlans, old: null,
    note: 'Plans and approval tab (/calendar?tab=plans). New plan and Add individual work: SM Manager (and Admin). Approvers see the same list and open a plan to review it. Read-only roles: list only, no buttons. No old capture of this tab in the audit.' },
  { file: 'creative_lead-calendar-tracker', role: 'creative_lead', active: 'calendar', title: 'Calendar', bell: 6, counts: { review: 13 }, body: calendarTracker, old: 'admin_calendar_tab_tracker',
    note: 'Content flow tracker tab. Paged at 25 rows, default "Not yet published", soonest first; the old tab rendered all 440 posts (110,277 px). Work time per step moves into the work detail and is not compared across people.' },
  { file: 'sm_manager-plan-grid', role: 'sm_manager', active: 'calendar', title: 'Plan grid', bell: 4, counts: { review: 2 }, body: () => planGrid(), old: null, back: 'Plans',
    note: 'Plan grid, edit mode, for the planner (SM Manager; Admin too). Sticky header row and first columns; problems shown in the cell and counted in the status bar. Phone: row cards with Edit row; Excel import stays on desktop.' },
  { file: 'creative_lead-plan-grid-review', role: 'creative_lead', active: 'calendar', title: 'Plan review', bell: 6, counts: { review: 13 }, body: planReview, old: 'admin_calendar_plan-grid', back: 'Plans',
    note: 'Review mode for approvers (Creative Manager, Marketing Growth Manager, Admin): approve rows, request changes with a reason, bulk decide, approve whole plan. Read-only roles see the rows without the buttons or checkboxes.' },
  { file: 'sm_manager-plan-row-form', role: 'sm_manager', active: 'calendar', title: 'Plan grid', bell: 4, counts: { review: 2 }, body: () => planGrid({ selected: true }), overlay: rowModal, old: null, back: 'Plans', phoneChrome: false,
    note: 'Plan row form as a modal (desktop) and a bottom sheet (phone). Fields from PlansTab / PlanGridRowPanel: posting date, type, topic, brief, workflow with owner and deadline per step, content link, remarks. Error shown on the field and summarised at the top.' },
  { file: 'creative_lead-work-items', role: 'creative_lead', active: 'work', title: 'Work', bell: 6, counts: { review: 13 }, body: workItems, old: 'admin_work',
    note: 'All work tab. Default: open steps, deadline soonest first, 25 per page (old default: all 1,422 rows, oldest first). Seen by every role except Executive; read-only roles see the same list.' },
  { file: 'creative_lead-work-detail', role: 'creative_lead', active: 'work', title: 'Work detail', bell: 6, counts: { review: 13 }, body: workDetail, old: 'admin_work_id', back: 'Work',
    note: 'Work detail for an approver with a step waiting: Approve deliverable (primary) and Request rework, as in WorkDetailPage. Read-only roles: no buttons. Owner contact shown because the code shows it to this role; hidden for Viewer and Executive.' },
  { file: 'sm_manager-work-issues', role: 'sm_manager', active: 'work', title: 'Work', bell: 4, counts: { review: 2 }, body: workIssues, old: 'admin_issues',
    routeNote: 'Old URL <code>/issues</code> redirects to <code>/work?tab=issues</code> (same filters kept in the query). The "Issues and Blockers" menu item is removed; its count shows on the tab. Role note: Resolve needs <code>blocker.resolve.any</code> (SM Manager, Admin). Approvers classify revision flags (<code>revision.classify</code>) and do not see Resolve. VERIFY who may report a blocker.',
    note: 'Issues and blockers, now a tab of Work. Figures shown are consistent with the dashboard (the audit saw 0 here vs 9 blocked on the dashboard: VERIFY in code).' },
];
