// Phase B · Batch 3: Team (Directory, Workload), Worker Profile (6 tabs + admin danger area),
// My Profile, Edit Profile + avatar crop, Settings (3 tabs). Flat SaaS direction.
import { ic, dot } from './lib.mjs';
import { pager } from './batch1.mjs';

const chip = (tone, text) => `<span class="chip ${tone}">${text}</span>`;
const ini = (name) => name.split(' ').map((w) => w[0]).join('').slice(0, 2);
const av = (name, size = 'sm') => `<span class="avatar ${size}">${ini(name)}</span>`;
const sel = (label, value, cls = '') => `<label class="field ${cls}"><span>${label}</span><span class="select">${value} ${ic('chevron')}</span></label>`;
const search = (ph, cls = '') => `<label class="field grow ${cls}"><span>Search</span><span class="input">${ic('search')}${ph}</span></label>`;
const BAND_TONE = { Available: 'progress', Busy: 'waiting', Over: 'blocked' };
const band = (b) => chip(BAND_TONE[b], b);
const badge = (role, title) => `<span class="badge ${role}">${title}</span>`;
const ROLE_TITLE = { admin: 'Admin', creative_head: 'Marketing Head', production_head: 'Production Head', creative_lead: 'Creative Manager', growth_lead: 'Marketing Growth Manager', sm_manager: 'SM Manager', executive: 'Executive', viewer: 'Viewer' };

// ── Team data (step counts: in progress, due in the next 7 days incl. overdue, limit) ──
// [name, role, jobRole, department, status, [inProgress, due, limit] | null, now | null]
const TEAM = [
  ['Anjali Krishnan', 'executive', 'Writer', 'Content', 'active', [2, 3, 4], ['Script', 'Campus tour reel', 'Due 30 Dec']],
  ['Arun Nair', 'admin', '', 'Operations', 'active', null, null],
  ['Deepak Joseph', 'executive', '', 'Content', 'active', [0, 0, 4], null],
  ['Fathima Rasheed', 'growth_lead', '', 'Marketing', 'active', null, null],
  ['Joseph Mathew', 'viewer', '', 'Management', 'active', null, null],
  ['Meera Pillai', 'creative_head', '', 'Marketing', 'active', null, null],
  ['Neha Suresh', 'executive', 'Graphic Designer', 'Design', 'active', [1, 2, 4], ['Design', 'Exam tips carousel', 'Due 28 Dec']],
  ['Nikhil Das', 'executive', 'All Rounder', 'Content', 'active', [3, 6, 4], ['Content', 'Scholarship test poster', 'Overdue since 24 Dec']],
  ['Rahul Varma', 'creative_lead', '', 'Creative', 'active', null, null],
  ['Riya Thomas', 'executive', 'Video Editor', 'Production', 'active', [2, 4, 4], ['Edit', 'Admissions open 2027 reel', 'Due 29 Dec']],
  ['Sara Menon', 'sm_manager', '', 'Social Media', 'active', [1, 2, 4], ['Post', 'Admissions open 2027 reel', 'Due 31 Dec']],
  ['Suresh Kumar', 'production_head', '', 'Production', 'active', null, null],
  ['Vishnu Prasad', 'executive', 'Cinematographer', 'Production', 'active', [2, 5, 5], ['Shoot', 'Faculty spotlight: Dr. Anitha', 'Due 30 Dec']],
];
const bandOf = ([, due, limit]) => (due > limit ? 'Over' : due <= 2 ? 'Available' : 'Busy');
const countsText = (w) => `${w[0]} in progress · ${w[1]} due this week`;
const teamTabs = (active) => `<nav class="page-tabs" role="tablist" aria-label="Team views">
          <a href="#" role="tab" aria-selected="${active === 'directory'}">Directory</a>
          <a href="#" role="tab" aria-selected="${active === 'workload'}">Workload</a>
        </nav>`;

// ── 1. Team · Directory (Admin) ─────────────────────────────────────────────
const directory = () => `        <div class="page-head">
          <div><h1>Team</h1><p>Everyone in Team-Space: role, department and what they are working on now.</p></div>
          <div class="toolbar"><a class="btn btn-primary" href="#">${ic('userplus')}Invite user</a></div>
        </div>
        ${teamTabs('directory')}
        <div class="filters">
          ${search('Name, job role or skill')}
          ${sel('Role', 'All roles')}
          ${sel('Department', 'All departments')}
          ${sel('Workload band', 'All bands')}
          <div class="field"><span>Status</span><span class="seg" role="group" aria-label="Status"><a href="#" aria-pressed="true">Active</a><a href="#">Suspended</a><a href="#">All</a></span></div>
          ${sel('Sort', 'Name, A to Z')}
        </div>
        <section class="card table-wrap"><table class="table">
          <thead><tr><th>Name</th><th>Role · job role</th><th>Department</th><th>Workload</th><th>Working on now</th></tr></thead>
          <tbody>
            ${TEAM.map(([n, r, j, d, , w, now]) => `<tr><td class="t"><span class="owner">${av(n)}<a href="#">${n}</a></span></td><td><span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${badge(r, ROLE_TITLE[r])}${j ? `<span>${j}</span>` : ''}${r === 'executive' && !j ? chip('changes', 'Can’t own steps') : ''}</span></td><td>${d}</td><td>${w ? `<span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${band(bandOf(w))}<span class="meta">${countsText(w)}</span></span>` : '<span class="meta">Does not take steps</span>'}</td><td>${now ? `<span style="display:flex;flex-direction:column"><a href="#" style="color:var(--ink);font-weight:500">${now[1]} · ${now[0]}</a><span class="meta${now[2].startsWith('Overdue') ? ' overdue' : ''}">${now[2].startsWith('Overdue') ? ic('clock') : ''}${now[2]}</span></span>` : '<span class="meta">Nothing in progress</span>'}</td></tr>`).join('\n            ')}
          </tbody></table>
          ${pager('Showing 13 of 13', 'by name', false)}
        </section>
        <div class="m-rows m-only">
          ${TEAM.slice(0, 7).map(([n, r, j, d, , w, now]) => `<a class="card" href="#" style="padding:var(--s-4);display:flex;flex-direction:column;gap:var(--s-2)"><span class="owner">${av(n, 'md')}<span style="display:flex;flex-direction:column"><b style="color:var(--ink);font-weight:600">${n}</b><span class="meta">${ROLE_TITLE[r]}${j ? ` · ${j}` : ''} · ${d}</span></span></span>${w ? `<span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${band(bandOf(w))}<span class="meta">${countsText(w)}</span></span>` : ''}${r === 'executive' && !j ? chip('changes', 'Can’t own steps') : ''}${now ? `<span class="meta">Now: ${now[1]} · ${now[0]}</span>` : ''}</a>`).join('\n          ')}
          <p class="meta" style="text-align:center">Showing 7 of 13</p><button class="btn btn-secondary" type="button">Load more</button>
        </div>`;

// ── 2. Team · Workload (Creative Manager) ───────────────────────────────────
const WL = TEAM.filter(([, , , , , w]) => w);
const lbar = ([, due, limit]) => {
  const scale = Math.max(due, limit);
  return `<span class="lbar" aria-hidden="true"><i class="${due > limit ? 'over' : ''}" style="width:${(due / scale) * 100}%"></i><b style="left:calc(${(limit / scale) * 100}% - 1px)"></b></span>`;
};
const workload = () => `        <div class="page-head">
          <div><h1>Team</h1><p>Steps in progress and due in the next 7 days (overdue included), against each person's limit. A planning view, sorted by name.</p></div>
          <div class="toolbar"><a class="btn btn-primary" href="#">${ic('userplus')}Suggest an owner</a></div>
        </div>
        ${teamTabs('workload')}
        <div class="chiprow" role="group" aria-label="Filter by band" style="margin-bottom:var(--s-4)">
          <a class="fchip" href="#">Available <span class="n">3</span></a><a class="fchip" href="#">Busy <span class="n">3</span></a><a class="fchip" href="#">Over <span class="n">1</span></a>
        </div>
        <div class="filters">
          ${search('Name')}
          ${sel('Job role', 'All job roles')}
          ${sel('Band', 'All bands')}
        </div>
        <section class="card table-wrap"><table class="table">
          <thead><tr><th>Name</th><th>In progress</th><th>Due this week</th><th>Limit</th><th>Band</th><th>Next due</th></tr></thead>
          <tbody>
            ${WL.map(([n, r, j, , , w, now]) => `<tr><td class="t"><a class="owner" href="#" aria-label="${n}: open steps">${av(n)}<span style="display:flex;flex-direction:column"><b style="color:var(--ink);font-weight:500">${n}</b><span class="meta">${j || ROLE_TITLE[r]}</span></span></a></td><td class="num">${w[0]}</td><td><span class="loadcell"><span class="n num${w[1] > w[2] ? ' over' : ''}">${w[1]} of ${w[2]}${w[1] > w[2] ? ` · ${w[1] - w[2]} over the limit` : ''}</span>${lbar(w)}</span></td><td><span style="display:inline-flex;align-items:center;gap:4px"><span class="num">${w[2]}</span><button class="icon-btn" aria-label="Change ${n}'s limit">${ic('edit')}</button></span></td><td>${band(bandOf(w))}</td><td class="num">${now ? (now[2].startsWith('Overdue') ? `<span class="overdue">${ic('clock')}24 Dec, overdue</span>` : now[2].replace('Due ', '')) : '<span class="meta">Nothing due</span>'}</td></tr>`).join('\n            ')}
          </tbody></table>
          ${pager('Showing 7 of 7', 'by name, never by load', false)}
        </section>
        <div class="m-rows m-only">
          ${WL.map(([n, r, j, , , w]) => `<a class="card" href="#" style="padding:var(--s-4);display:flex;flex-direction:column;gap:var(--s-2)"><span class="owner">${av(n, 'md')}<span style="display:flex;flex-direction:column;flex:1"><b style="color:var(--ink);font-weight:600">${n}</b><span class="meta">${j || ROLE_TITLE[r]}</span></span>${band(bandOf(w))}</span><span class="n num" style="color:${w[1] > w[2] ? 'var(--danger)' : 'var(--ink)'};font-weight:600">${w[1]} of ${w[2]} due this week${w[1] > w[2] ? ` · ${w[1] - w[2]} over` : ''}</span>${lbar(w)}<span class="meta">${w[0]} in progress</span></a>`).join('\n          ')}
        </div>
        <p class="legend-line" style="margin-top:var(--s-4)"><span>${band('Available')} 2 or fewer due this week</span><span>${band('Busy')} 3 up to the limit</span><span>${band('Over')} more than the limit (shown as the real number)</span><span>The black mark on each bar is the person's limit.</span></p>`;

// ── Worker Profile pieces ───────────────────────────────────────────────────
const RIYA = { name: 'Riya Thomas', job: 'Video Editor', dept: 'Production', since: 'Mar 2025', last: '26 Dec 2026', limit: 4, email: 'riya.thomas@haca.example', phone: '+91 98470 21436', prefs: ['Reels', 'Long-form video'], skills: ['Premiere Pro', 'DaVinci Resolve', 'Colour grading'] };
const VISHNU = { name: 'Vishnu Prasad', job: 'Cinematographer', dept: 'Production', since: 'Oct 2026', last: '26 Dec 2026', limit: 5, email: 'vishnu.prasad@haca.example', phone: '+91 94460 55120', prefs: ['Shoot'], skills: ['Sony FX3', 'Lighting', 'Gimbal'] };
const ANJALI = { name: 'Anjali Krishnan', job: 'Writer', dept: 'Content', since: 'Jan 2025', last: 'Today', limit: 4, email: 'anjali.krishnan@haca.example', phone: '+91 99610 33842', prefs: ['Script', 'Content'], skills: ['Malayalam copy', 'Scriptwriting', 'Storyboards'], langs: ['Malayalam', 'English', 'Hindi'] };

const profileHead = (p, { actions = '', self = false, back = true, editAvatar = false } = {}) => `${back ? `        <nav class="crumbs"><a href="#">${ic('back')}Team</a></nav>` : ''}
        <section class="card">
          <div class="phead">
            ${editAvatar ? `<button class="avatar-edit" aria-label="Change profile photo"><span class="avatar lg">${ini(p.name)}</span><span class="cam">${ic('camera')}</span></button>` : `<span class="avatar lg">${ini(p.name)}</span>`}
            <div class="who">
              <h1>${p.name} ${chip('approved', 'Active')}</h1>
              <div class="line">${badge('executive', 'Executive')}<span>${p.job}</span>${dot}<span>${p.dept}</span></div>
              <div class="line meta"><span>Member since ${p.since}</span>${dot}<span>Last sign-in ${p.last}</span>${dot}<span>Limit: ${p.limit} steps due a week</span></div>
            </div>
            ${actions ? `<div class="toolbar">${actions}</div>` : ''}
          </div>
          <div class="pfacts">
            <div>${ic('mail')}<span>${p.email}</span><span class="ro-tag">${ic('lock')}Official</span></div>
            <div>${ic('phone')}<span class="num">${p.phone}</span></div>
            <div><a href="#">${ic('chat')}WhatsApp message</a></div>
          </div>
          <div class="ptags"><span class="lbl">Work preferences</span>${p.prefs.map((x) => `<span class="tag">${x}</span>`).join('')}<span class="lbl gap">Skills</span>${p.skills.map((x) => `<span class="tag">${x}</span>`).join('')}</div>
        </section>`;
const PROFILE_TABS = [['overview', 'Overview'], ['work', 'Work'], ['report', 'Report'], ['ratings', 'Ratings'], ['activity', 'Activity'], ['changes', 'Changes Log']];
const ptabs = (active, changes = true) => `<nav class="page-tabs" role="tablist" aria-label="Profile sections" style="margin-top:var(--s-6)">
          ${PROFILE_TABS.filter(([k]) => changes || k !== 'changes').map(([k, l]) => `<a href="#" role="tab" aria-selected="${k === active}">${l}</a>`).join('')}
        </nav>`;
const leadActions = `<a class="btn btn-secondary" href="#">${ic('users')}Reassign steps</a><a class="btn btn-secondary" href="#">${ic('sliders')}Edit operational details</a>`;

const WEEKS = [['3 Nov', 3], ['10 Nov', 4], ['17 Nov', 2], ['24 Nov', 5], ['1 Dec', 4], ['8 Dec', 3], ['15 Dec', 6], ['22 Dec', 4]];
const overviewTab = (p, own = false) => `        <div class="grid-2">
          <section class="card" aria-labelledby="h-now">
            <div class="card-head"><h2 id="h-now">Right now</h2><span class="n num">2</span></div>
            <div class="card-body"><ul class="rows">
              <li class="row"><div class="body"><a class="title" href="#">${own ? 'Campus tour reel · Script' : 'Admissions open 2027 reel · Edit'}</a><div class="line">${chip('waiting', 'Waiting for approval')}${dot}<span>Sent 26 Dec, 16:10</span></div></div></li>
              <li class="row"><div class="body"><a class="title" href="#">${own ? 'Parent meet invite · Content' : 'Placement results 2026 · Edit'}</a><div class="line">${chip('progress', 'In progress')}${dot}<span>${own ? 'You started 26 Dec, 10:05' : 'Started 26 Dec, 10:05'}</span></div></div></li>
            </ul></div>
          </section>
          <section class="card" aria-labelledby="h-next">
            <div class="card-head"><h2 id="h-next">Next up</h2><span class="n num">2</span></div>
            <div class="card-body"><ul class="mini">
              <li><span class="when">Tue 29</span><span class="t"><b>${own ? 'Student testimonial: Rahul · Script' : 'Open house reel · Edit'}</b><span>SM · unlocks when ${own ? 'Content' : 'Shoot'} is approved</span></span></li>
              <li><span class="when">Fri 1</span><span class="t"><b>${own ? 'New Year greeting · Content' : 'Faculty spotlight: Dr. Anitha · Edit'}</b><span>SM · unlocks when ${own ? 'the plan is approved' : 'Shoot is approved'}</span></span></li>
            </ul></div>
          </section>
        </div>
        <section class="card" aria-labelledby="h-trend" style="margin-top:var(--s-5)">
          <div class="card-head"><h2 id="h-trend">Steps due per week</h2><span class="n">Last 8 weeks</span></div>
          <div class="bars" role="img" aria-label="Steps due per week, last 8 weeks: ${WEEKS.map(([w, n]) => `${w} ${n}`).join(', ')}">
            ${WEEKS.map(([w, n]) => `<div><b class="num">${n}</b><i style="height:${n * 15}px"></i><span>${w}</span></div>`).join('')}
          </div>
        </section>`;

// ── 3. Profile · Overview (Creative Manager viewing an Executive) ───────────
const profOverview = () => `${profileHead(RIYA, { actions: leadActions })}
        ${ptabs('overview')}
${overviewTab(RIYA)}`;

// ── 4. Profile · Work ───────────────────────────────────────────────────────
const WORKS = [
  ['Edit', 'waiting', 'Waiting for approval', 'Ads', 'Admissions open 2027 reel', '29 Dec', '3h 40m', '0h 20m', 1, true],
  ['Edit', 'progress', 'In progress', 'Sales', 'Placement results 2026', '30 Dec', '2h 05m', '—', 0, false],
  ['Edit', 'approved', 'Approved', 'SM', 'Open house invite reel', '22 Dec', '4h 15m', '1d 2h', 2, false],
  ['Edit', 'approved', 'Approved', 'A&amp;M', 'Annual day highlights', '18 Dec', '6h 30m', '0d 5h', 0, false],
];
const profWork = () => `${profileHead(RIYA, { actions: leadActions })}
        ${ptabs('work')}
        <section class="card" aria-labelledby="h-works">
          <div class="card-head"><h2 id="h-works">Assigned steps</h2><span class="n num">31</span><span class="end">${sel('Show', 'All statuses')}</span></div>
          ${WORKS.map(([st, tone, label, cal, t, due, work, wait, rev, open]) => `<div class="witem">
            <div class="top"><div class="t"><div class="chips"><span class="tag">${st}</span>${chip(tone, label)}<span class="cal ${cal === 'A&amp;M' ? 'am' : cal.toLowerCase()}">${cal}</span></div><b>${t}</b></div><button class="btn btn-ghost" aria-expanded="${open}">${ic(open ? 'chevron' : 'right')}Timeline</button></div>
            <div class="metrics"><div><span>Due</span><b class="num">${due}</b></div><div><span>Net work time</span><b class="num">${work}</b></div><div><span>Approval wait</span><b class="num">${wait}</b></div><div><span>Revisions</span><b class="num">${rev}</b></div></div>
            ${open ? '<div class="timeline"><div>Assigned <b>20 Dec, 09:00</b></div><div>Unlocked <b>24 Dec, 18:20</b></div><div>Started <b>25 Dec, 10:05</b></div><div>Submitted v1 <b>25 Dec, 17:40</b></div><div>Changes requested <b>26 Dec, 11:00</b></div><div>Submitted v2 <b>26 Dec, 16:10</b></div></div>' : ''}
          </div>`).join('\n          ')}
          ${pager('Showing 4 of 31', 'due date, latest first', true)}
        </section>`;

// ── 5. Profile · Report (anti-ranking notice, quality block, downloads) ─────
const profReport = () => `${profileHead(RIYA, { actions: leadActions })}
        ${ptabs('report')}
        <p class="info-note" style="margin-bottom:var(--s-5)">${ic('shield')}<span>For coaching only: these are this person's own figures, the same as Reports shows for them; nothing is compared with anyone else.</span></p>
        <div class="filters">
          <div class="field"><span>Period</span><span class="seg" role="group" aria-label="Period"><a href="#">Weekly</a><a href="#" aria-pressed="true">Monthly</a><a href="#">Yearly</a></span></div>
          ${sel('Month', 'December 2026')}
          <span class="toolbar" style="margin-left:auto;align-self:flex-end"><a class="btn btn-secondary" href="#">${ic('download')}Download PDF</a><a class="btn btn-ghost" href="#">${ic('file')}Export CSV</a></span>
        </div>
        <div class="kpis">
          <div class="card kpi"><span class="label">Planned</span><span class="value num">14</span><span class="sub">steps this month</span></div>
          <div class="card kpi"><span class="label">Completed</span><span class="value num">11</span><span class="sub">approved or posted</span></div>
          <div class="card kpi"><span class="label">Pending</span><span class="value num">3</span><span class="sub">still open</span></div>
          <div class="card kpi"><span class="label">Late / overdue now</span><span class="value num">0</span><span class="sub">none overdue</span></div>
        </div>
        <div class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-top:var(--s-4)">
          <section class="card kpi" aria-label="Average rating"><span class="label">Average rating</span><span class="value num" style="display:flex;align-items:center;gap:6px">${ic('star')}4.3</span><span class="sub">7 ratings in this period</span></section>
          <section class="card kpi" aria-label="Rating distribution"><span class="label">Rating distribution</span><ul class="dist" aria-label="Ratings by score">${[[5, 3], [4, 3], [3, 1], [2, 0], [1, 0]].map(([s, n]) => `<li><span class="num">${s}★</span><span class="meter"><i style="width:${(n / 3) * 100}%"></i></span><span class="num">${n}</span></li>`).join('')}</ul></section>
          <section class="card kpi" aria-label="First-pass approval"><span class="label">First-pass approval</span><span class="value num">57%</span><span class="sub">4 of 7 finished review steps approved without changes</span></section>
        </div>`;

// ── 6. Profile · Ratings (fewer than 3: collecting baseline) ────────────────
const profRatings = () => `${profileHead(VISHNU, { actions: leadActions })}
        ${ptabs('ratings')}
        <section class="card" aria-labelledby="h-rat">
          <div class="card-head"><h2 id="h-rat">Ratings and feedback summary</h2></div>
          <div class="baseline"><span class="ring num" aria-hidden="true">2 / 3</span>
            <div><b style="color:var(--ink);font-weight:600;font-size:var(--fs-16)">Collecting baseline</b>
              <p style="color:var(--text-2);margin-top:4px;max-width:60ch">2 ratings so far. The average stays hidden until there are at least 3, so one early review never defines anyone.</p></div></div>
        </section>`;

// ── 7. Profile · Activity ───────────────────────────────────────────────────
const ACT = [
  ['Submitted Edit v2', 'Admissions open 2027 reel', 'Riya Thomas', '26 Dec, 16:10'],
  ['Changes requested on Edit v1', 'Admissions open 2027 reel', 'Rahul Varma', '26 Dec, 11:00'],
  ['Started Edit', 'Placement results 2026', 'Riya Thomas', '26 Dec, 10:05'],
  ['Submitted Edit v1', 'Admissions open 2027 reel', 'Riya Thomas', '25 Dec, 17:40'],
  ['Step assigned', 'Faculty spotlight: Dr. Anitha · Edit', 'Sara Menon', '24 Dec, 09:30'],
  ['Approved Edit v2', 'Open house invite reel', 'Fathima Rasheed', '22 Dec, 15:20'],
];
const profActivity = () => `${profileHead(RIYA, { actions: leadActions })}
        ${ptabs('activity')}
        <section class="card" aria-labelledby="h-act">
          <div class="card-head"><h2 id="h-act">Recent activity</h2></div>
          <div class="card-body"><ul class="rows">
            ${ACT.map(([a, t, who, when]) => `<li class="row"><div class="body"><span class="title" style="color:var(--ink);font-weight:500">${a}</span><div class="line"><a href="#">${t}</a>${dot}<span>by ${who}</span></div></div><span class="end meta num">${when}</span></li>`).join('\n            ')}
          </ul></div>
          ${pager('Showing 6 of 48', 'newest first', true)}
        </section>`;

// ── 8. Profile · Changes Log ────────────────────────────────────────────────
const CHG = [
  ['12 Dec 2026, 10:14', 'Rahul Varma', 'Limit', '3', '4', 'Handles reels and long-form now'],
  ['3 Nov 2026, 16:40', 'Arun Nair', 'Department', 'Content', 'Production', 'Moved to the production team'],
  ['3 Nov 2026, 16:40', 'Arun Nair', 'Job role', 'All Rounder', 'Video Editor', 'Moved to the production team'],
  ['14 Aug 2026, 09:02', 'Rahul Varma', 'Work preferences', 'Reels', 'Reels, Long-form video', 'Asked to take long-form edits'],
];
const profChanges = () => `${profileHead(RIYA, { actions: leadActions })}
        ${ptabs('changes')}
        <section class="card table-wrap" aria-labelledby="h-chg">
          <div class="card-head"><h2 id="h-chg">Operational changes</h2><span class="n">Who changed what, and why</span></div>
          <table class="table"><thead><tr><th>Date and time</th><th>Changed by</th><th>Field</th><th>Old value</th><th>New value</th><th>Reason</th></tr></thead><tbody>
            ${CHG.map(([d, who, f, o, n, r]) => `<tr><td class="num">${d}</td><td><span class="owner">${av(who)}${who}</span></td><td>${f}</td><td style="color:var(--text-2)">${o}</td><td style="color:var(--ink);font-weight:500">${n}</td><td>${r}</td></tr>`).join('\n            ')}
          </tbody></table>
          ${pager('Showing 4 of 4', 'newest first', false)}
        </section>
        <div class="m-rows m-only">
          ${CHG.map(([d, who, f, o, n, r]) => `<div class="card" style="padding:var(--s-4);display:flex;flex-direction:column;gap:var(--s-2)"><b style="color:var(--ink);font-weight:600">${f}: ${o} → ${n}</b><span class="meta">${who}${dot}${d}</span><span>${r}</span></div>`).join('\n          ')}
        </div>`;

// ── 9. Profile · Admin view with the danger area ────────────────────────────
const DANGER = [
  ['Change role', 'Moves this person to another role. A reason is required.', 'Change role', 'btn-secondary'],
  ['Reset password', 'Their password stops working. They set a new one with “Forgot password?” on the sign-in page. No email is sent by this action.', 'Reset password', 'btn-danger'],
  ['Regenerate password', 'Creates a temporary password you see once and hand over directly. They are signed out everywhere and must change it after signing in.', 'Regenerate password', 'btn-danger'],
  ['Force logout', 'Ends all of their sessions on every device. A page already open can keep working for a few minutes.', 'Force logout', 'btn-danger'],
  ['Suspend', 'They are signed out and cannot sign in until reactivated. A reason is required and kept in the access history.', 'Suspend', 'btn-danger'],
];
const profAdmin = () => `${profileHead(RIYA, { actions: `<a class="btn btn-secondary" href="#">${ic('users')}Reassign steps</a><a class="btn btn-secondary" href="#">${ic('sliders')}Edit operational details</a><a class="btn btn-primary" href="#">${ic('edit')}Edit profile</a>`, editAvatar: true })}
        ${ptabs('overview')}
${overviewTab(RIYA)}
        <section class="danger-zone" aria-labelledby="h-danger" style="margin-top:var(--s-8)">
          <header>${ic('alert')}<h2 id="h-danger">Account controls</h2><p>Admin only · each one asks you to confirm</p></header>
          <ul>
            ${DANGER.map(([t, d, b, cls]) => `<li><span class="t"><b>${t}</b><span>${d}</span></span><a class="btn ${cls}" href="#">${b}</a></li>`).join('\n            ')}
          </ul>
        </section>`;

// ── 10. My Profile (Executive, own) ─────────────────────────────────────────
const transparency = `<p class="info-note" style="margin-bottom:var(--s-5)">${ic('info')}<span>Your work history, timings and ratings are visible to the Admin, Marketing Head, Production Head, Creative Manager, Marketing Growth Manager and SM Manager.</span></p>`;
const myProfile = () => `        ${transparency}
${profileHead(ANJALI, { actions: `<a class="btn btn-primary" href="#">${ic('edit')}Edit profile</a>`, back: false, editAvatar: true })}
        ${ptabs('overview', false)}
${overviewTab(ANJALI, true)}`;

// ── 11. Edit Profile modal ──────────────────────────────────────────────────
const editModal = `<div class="scrim">
    <form class="modal wide" role="dialog" aria-modal="true" aria-labelledby="ep-title">
      <header><div><h2 id="ep-title">Edit your profile</h2><p>Keep your details, contact numbers and skills up to date.</p></div><button class="icon-btn" type="button" aria-label="Close">${ic('x')}</button></header>
      <div class="mbody">
        <div style="display:flex;gap:var(--s-4);align-items:center"><span class="avatar lg">AK</span><div style="flex:1"><b style="color:var(--ink);font-weight:600">Profile photo</b><p class="meta">Shown beside your name everywhere.</p></div><a class="btn btn-secondary" href="#">${ic('camera')}Change photo</a></div>
        <div class="fgrid">
          <label class="field"><span>Full legal name <span class="req">*</span></span><span class="input filled">Anjali Krishnan</span><span class="help">Used in reports and formal records.</span></label>
          <label class="field"><span>Preferred name</span><span class="input filled">Anju</span><span class="help">Shown on the calendar, cards and chat. Up to 60 characters.</span></label>
          <div class="field full"><span>Registered email</span><span class="input locked-input">${ic('lock')}anjali.krishnan@haca.example</span><span class="help">${ic('lock')} Your registered email can't be changed here because it is how you sign in. Ask an Admin to change it.</span></div>
          <label class="field"><span>Mobile number <span class="req">*</span></span><span class="input filled num">+91 99610 33842</span><span class="help">With the country code, for example +91 98765 43210.</span></label>
          <label class="field"><span style="display:flex;align-items:center;width:100%">WhatsApp number<span class="counter" style="display:inline-flex;align-items:center;gap:6px;color:var(--text)"><span class="chk on"></span>Same as mobile</span></span><span class="input locked-input num">+91 99610 33842</span></label>
          <label class="field full"><span style="display:flex;width:100%">About you<span class="counter num">148 / 200</span></span><span class="textarea" style="min-height:76px;color:var(--ink)">Scriptwriter for reels and testimonials. I write Malayalam and English scripts, and I like turning student stories into 30-second hooks.</span></label>
          <div class="field full"><span>Languages (up to 5)</span><span class="tagpick">${ANJALI.langs.map((l) => `<span class="tag">${l}<button type="button" aria-label="Remove ${l}">${ic('x')}</button></span>`).join('')}</span><span class="input">e.g. Tamil, then press Add</span></div>
          <div class="field full"><span>Skills and tools (up to 10, each up to 30 characters)</span><span class="tagpick">${ANJALI.skills.map((l) => `<span class="tag">${l}<button type="button" aria-label="Remove ${l}">${ic('x')}</button></span>`).join('')}</span><span class="input filled error">Long-form documentary scriptwriting</span><span class="err" role="alert">${ic('alert')}A skill can be up to 30 characters.</span></div>
        </div>
      </div>
      <footer><a class="btn btn-secondary" href="#">Cancel</a><a class="btn btn-primary" href="#">Save changes</a></footer>
    </form>
  </div>`;

// ── 12. Avatar crop modal ───────────────────────────────────────────────────
const cropModal = `<div class="scrim">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="cr-title" style="max-width:520px">
      <header><div><h2 id="cr-title">Profile photo</h2><p>Drag to position. Your photo shows as a circle.</p></div><button class="icon-btn" aria-label="Close">${ic('x')}</button></header>
      <div class="mbody">
        <div class="crop" role="img" aria-label="Photo with a circular crop area"><span class="photo"></span><span class="mask"></span><span class="hint">Drag the photo to move it</span></div>
        <div class="zoom"><button class="icon-btn" aria-label="Zoom out">${ic('zoomout')}</button><span class="range" role="slider" aria-label="Zoom" aria-valuemin="1" aria-valuemax="3" aria-valuenow="1.4"><i></i><b></b></span><button class="icon-btn" aria-label="Zoom in">${ic('zoomin')}</button><button class="icon-btn" aria-label="Reset position and zoom">${ic('reset')}</button></div>
        <p class="meta">PNG, JPG or WEBP, up to 5 MB.</p>
        <a class="btn btn-ghost m-only" href="#" style="color:var(--danger);align-self:flex-start">${ic('trash')}Remove current photo</a>
      </div>
      <footer><a class="btn btn-ghost lead" href="#" style="color:var(--danger)">${ic('trash')}Remove current photo</a><a class="btn btn-secondary" href="#">Choose another</a><a class="btn btn-primary" href="#">${ic('check')}Save photo</a></footer>
    </div>
  </div>`;

// ── Settings ────────────────────────────────────────────────────────────────
const settingsShell = (active, inner) => `        <div class="page-head"><div><h1>Settings</h1><p>Your password, devices, notifications and preferences.</p></div></div>
        <div class="settings">
          <nav class="vnav" aria-label="Settings sections">
            <a href="#"${active === 'security' ? ' aria-current="page"' : ''}>${ic('key')}Security and devices</a>
            <a href="#"${active === 'notifications' ? ' aria-current="page"' : ''}>${ic('bell')}Notifications</a>
            <a href="#"${active === 'preferences' ? ' aria-current="page"' : ''}>${ic('sliders')}Preferences</a>
          </nav>
          <div class="stack">
${inner}
          </div>
        </div>`;
const security = () => settingsShell('security', `            <section class="card" aria-labelledby="h-pw">
              <div class="card-head"><h2 id="h-pw">Change password</h2></div>
              <div class="card-body stack" style="padding:var(--s-5)">
                <div class="fgrid">
                  <label class="field full"><span>Current password</span><span class="input filled">••••••••••</span></label>
                  <label class="field"><span>New password</span><span class="input filled">••••••••••••</span></label>
                  <label class="field"><span>Confirm new password</span><span class="input filled">••••••••••••</span></label>
                </div>
                <ul class="reqs" aria-label="Password requirements">
                  <li class="ok">${ic('done')}At least 8 characters</li><li class="ok">${ic('done')}At least one letter</li><li class="ok">${ic('done')}At least one number</li><li class="ok">${ic('done')}Different from your current password</li>
                </ul>
                <p class="readonly-note">${ic('lock')}We always email you when your password changes. This can't be turned off.</p>
                <div><a class="btn btn-primary" href="#">Update password</a></div>
              </div>
            </section>
            <section class="card" aria-labelledby="h-dev">
              <div class="card-head"><h2 id="h-dev">Devices and sessions</h2><span class="end"><a class="btn btn-secondary" href="#">${ic('logout')}Sign out all other devices</a></span></div>
              <div class="session" style="border-top:0"><span class="ico">${ic('laptop')}</span><span class="t"><b>Chrome on Windows</b> <span class="chip approved">This device</span><span>Active now</span></span></div>
              <div class="session"><span class="ico">${ic('smartphone')}</span><span class="t"><b>Safari on iPhone</b><span>Last active 26 Dec, 09:12</span></span><a class="btn btn-secondary" href="#">Sign out</a></div>
              <div class="session"><span class="ico">${ic('smartphone')}</span><span class="t"><b>Chrome on Android</b><span>Last active 21 Dec, 18:40</span></span><a class="btn btn-secondary" href="#">Sign out</a></div>
            </section>`);
const sw = (on, locked = false, label = '') => `<span class="swcell"><span class="sw${on ? ' on' : ''}${locked ? ' locked' : ''}" role="switch" aria-checked="${on}"${locked ? ' aria-disabled="true"' : ''} aria-label="${label}"></span></span>`;
const NOTIF = [
  ['My steps and handoffs', 'A step is assigned to you, unlocks, or is handed over', true, true],
  ['Messages, threads and comments', 'Comments in the Writing Studio, workspaces and Review Studio', true, false],
  ['Deadlines and overdue', 'A warning 24 hours before a due date, and overdue notices', true, true],
  ['Team chat and groups', 'Messages, replies and mentions in team conversations', true, false, true],
];
const notifications = () => settingsShell('notifications', `            <section class="card" aria-labelledby="h-nt">
              <div class="card-head"><h2 id="h-nt">Notifications</h2><span class="n">Choose in-app and email for each kind</span></div>
              <div class="nrow head"><span>Kind</span><span>In-app</span><span>Email</span></div>
              ${NOTIF.map(([t, d, a, e, mentions]) => `<div class="nrow"><span class="t"><b>${t}</b><span>${d}</span>${mentions ? `<span class="sub"><span class="chk on"></span>Mentions only: mute other messages</span>` : ''}</span>${sw(a, false, `${t}, in-app`)}${sw(e, false, `${t}, email`)}</div>`).join('\n              ')}
              <div class="nrow locked"><span class="t"><b style="display:flex;gap:6px;align-items:center">${ic('lock')}Security alerts <span class="ro-tag">Always on</span></b><span>Password changes, sign-ins on a new device and signed-out sessions. Always on to protect your account.</span></span>${sw(true, true, 'Security alerts, in-app, always on')}${sw(true, true, 'Security alerts, email, always on')}</div>
              <div class="pager" style="justify-content:flex-end"><a class="btn btn-primary" href="#">Save notifications</a></div>
            </section>`);
const preferences = () => settingsShell('preferences', `            <section class="card" aria-labelledby="h-pr">
              <div class="card-head"><h2 id="h-pr">Preferences</h2><span class="n">Start page, dates and the calendar week</span></div>
              <div class="card-body" style="padding:var(--s-5)">
                <div class="fgrid">
                  ${sel('Start page after sign-in', 'Home (your work home)', 'full')}
                  ${sel('Date format', 'DD/MM/YYYY')}
                  ${sel('Time format', '12-hour (02:30 PM)')}
                  ${sel('Week starts on', 'Monday', 'full')}
                </div>
                <div style="margin-top:var(--s-5)"><a class="btn btn-primary" href="#">Save preferences</a></div>
              </div>
            </section>`);

const TEAM_ROUTE = 'Team becomes one page with two tabs. <code>/team</code> opens Directory (unchanged). <code>/workload</code> redirects to <code>/team?tab=workload</code>. <code>/team/members/:id/work</code> still redirects to <code>/team</code>.';
export const BATCH3 = [
  { file: 'admin-team-directory', role: 'admin', active: 'team', title: 'Team', bell: 3, counts: { review: 4 }, body: directory, old: 'admin_team', routeNote: TEAM_ROUTE,
    note: 'Team Directory, Admin (Invite user needs user.manage, TeamDirectoryPage.tsx:52, 149). Visible to roles with people.view: Admin, Marketing Head, Production Head, Creative Manager, Marketing Growth Manager, SM Manager (App.tsx route guard; API team/routes.js:34). Not Executive, not Viewer. Sort: Name A-Z / Z-A, Department, Job role only (server refuses load, team/service.js:181-183). Bands are the code\'s step-count bands. No contact details on the list (the code shows none). "Can\'t own steps" for an Executive with no worker job role (TeamDirectoryPage.tsx:372-384). Table on desktop, cards on the phone.' },
  { file: 'creative_lead-team-workload', role: 'creative_lead', active: 'team', title: 'Team', bell: 6, counts: { review: 13 }, body: workload, old: 'admin_workload', routeNote: TEAM_ROUTE,
    note: 'Team · Workload. Step-taking people only (Executives, SM Manager), sorted by name (workload/service.js:91-101). Due this week = steps to act on due in the next 7 days, overdue included, against the person\'s limit (default 4); unclamped ("6 of 4 · 2 over the limit"). Bands Available / Busy / Over (shared index.ts:4802-4806). DECISION PENDING: the brief asks Healthy <65 % / High 65-85 % / Overloaded >85 %; the code has no percentages (workload/routes.js:6-7). Edit limit: people.manage_operational (Creative Manager, Marketing Growth Manager, Admin). Suggest an owner: assignment.override.' },
  { file: 'creative_lead-profile-overview', role: 'creative_lead', active: 'team', title: 'Riya Thomas', bell: 6, counts: { review: 13 }, body: profOverview, old: 'admin_team_id', back: 'Team',
    note: 'Worker Profile, Overview tab, Creative Manager viewing an Executive. Tabs for an Executive\'s profile: Overview, Work, Report, Ratings, Activity, plus Changes Log for Admin, Creative Manager and Marketing Growth Manager only (WorkerProfilePage.tsx:296-306). Actions for the Creative Manager: Reassign steps, Edit operational details; no Edit profile (self or Admin only). Contact details shown: hidden only from Executive and Viewer, who cannot open other profiles anyway. Right now, Next up and Steps due per week (last 8 weeks) from the code.' },
  { file: 'creative_lead-profile-work', role: 'creative_lead', active: 'team', title: 'Riya Thomas', bell: 6, counts: { review: 13 }, body: profWork, old: null, back: 'Team',
    note: 'Work tab: each step with stage, status, calendar, due, net work time, approval wait, revisions, and a Timeline that opens in place (WorkerProfilePage.tsx:1052-1150). Paging pattern applied.' },
  { file: 'creative_lead-profile-report', role: 'creative_lead', active: 'team', title: 'Riya Thomas', bell: 6, counts: { review: 13 }, body: profReport, old: null, back: 'Team',
    note: 'Report tab (was "Performance"; R4). The anti-ranking notice exactly where the code shows it (ProfileReportTab.tsx COACHING_NOTE). Same report as Reports with the person fixed: Planned, Completed, Pending, Late / overdue now; quality block with average (7 ratings, so shown), distribution and first-pass approval. Download PDF and Export CSV need team.profile.report. The full report sections below (Why delays happened, By calendar, Works) are unchanged and not drawn here.' },
  { file: 'creative_lead-profile-ratings', role: 'creative_lead', active: 'team', title: 'Vishnu Prasad', bell: 6, counts: { review: 13 }, body: profRatings, old: null, back: 'Team',
    note: 'Ratings tab with fewer than 3 ratings: "Collecting baseline" (COLLECTING_BASELINE, shared index.ts:4346); the code\'s text is "Fewer than 3 ratings received. Average rating is kept confidential until minimum 3 reviews are recorded." (WorkerProfilePage.tsx:1200-1203). With 3 or more, the average and the count show (see the Report tab).' },
  { file: 'creative_lead-profile-activity', role: 'creative_lead', active: 'team', title: 'Riya Thomas', bell: 6, counts: { review: 13 }, body: profActivity, old: null, back: 'Team',
    note: 'Activity tab: the code lists action, entity and actor with a timestamp (WorkerProfilePage.tsx:1210-1236). Redesign writes each event as a plain sentence with the work item as a link. Paging pattern applied.' },
  { file: 'creative_lead-profile-changes', role: 'creative_lead', active: 'team', title: 'Riya Thomas', bell: 6, counts: { review: 13 }, body: profChanges, old: null, back: 'Team',
    note: 'Changes Log tab: Date and time, Changed by, Field, Old value, New value, Reason (WorkerProfilePage.tsx:1238-1270). Shown to Admin, Creative Manager and Marketing Growth Manager only. GAP: the API also allows Marketing Head, Production Head and SM Manager (team/routes.js:45).' },
  { file: 'admin-profile-account', role: 'admin', active: 'team', title: 'Riya Thomas', bell: 3, counts: { review: 4 }, body: profAdmin, old: 'admin_team_id', back: 'Team',
    note: 'Admin view. Edit profile, Reassign steps and Edit operational details stay in the header. The admin-only account actions (AdminAccountActions.tsx: Change role, Reset password, Regenerate password, Force logout; Suspend from WorkerProfilePage.tsx:777-787, 618-630) move to a separate "Account controls" danger area at the end of the page, never beside Edit profile, each with its consequence in one line from the code\'s confirm dialogs. Never shown on the Admin\'s own profile.' },
  { file: 'executive-my-profile', role: 'executive', active: '', title: 'My profile', bell: 5, counts: { review: 1 }, body: myProfile, old: 'writer1_profile', back: '',
    routeNote: '<code>/profile</code> unchanged; the account menu links here.',
    note: 'My Profile (Executive, /profile). The transparency notice exactly as the code shows it to a worker on their own profile (WorkerProfilePage.tsx:653-662). Own figures only; no Changes Log; Report tab without downloads (an Executive has no team.profile.report). Photo editable (self).' },
  { file: 'executive-edit-profile', role: 'executive', active: '', title: 'My profile', bell: 5, counts: { review: 1 }, body: myProfile, overlay: editModal, old: null,
    note: 'Edit profile modal (self). Registered email locked for non-admins with the explanation (WorkerProfilePage.tsx:1530-1570). Mobile number and WhatsApp with "Same as mobile" exactly as the code; no verification-code step because PHONE_VERIFICATION_REQUIRED is false (shared index.ts:1433). Bio counter shows 200, the server limit (BUG: the code shows 500, WorkerProfilePage.tsx:1737-1741, server max 200, index.ts:1462). Languages up to 5, skills up to 10 at 30 characters each (index.ts:1461-1466), with the skill-length error shown.' },
  { file: 'executive-avatar-crop', role: 'executive', active: '', title: 'My profile', bell: 5, counts: { review: 1 }, body: myProfile, overlay: cropModal, old: null,
    note: 'Avatar crop (AvatarCropModal.tsx): circular crop, drag to position, zoom slider with zoom buttons, reset, PNG/JPG/WEBP up to 5 MB, Remove current photo (asks to confirm), Save photo. "Choose another" is the file picker the code opens from the drop area.' },
  { file: 'executive-settings-security', role: 'executive', active: '', title: 'Settings', bell: 5, counts: { review: 1 }, body: security, old: 'admin_settings',
    routeNote: '<code>/settings</code> opens Security and devices; <code>/settings?tab=notifications</code> (the link in notification emails) and <code>?tab=preferences</code> keep working.',
    note: 'Settings has three tabs in the code (SettingsPage.tsx:36-38): Security and devices (password and sessions together), Notifications, Preferences. Sessions stay inside Security, as in the code. Password rules from the code; the mandatory security email is shown as a fact, not a switch. A temporary password locks the other tabs (not drawn).' },
  { file: 'executive-settings-notifications', role: 'executive', active: '', title: 'Settings', bell: 5, counts: { review: 1 }, body: notifications, old: null,
    note: 'Notification kinds shown to an Executive (SettingsPage.tsx:257-300): My steps, Messages, Deadlines, Team chat (with Mentions only). Approvals, Plan updates and System rows show only to other roles. Security alerts drawn as a locked, always-on row (the code states it in a note: "Security alerts cannot be disabled").' },
  { file: 'executive-settings-preferences', role: 'executive', active: '', title: 'Settings', bell: 5, counts: { review: 1 }, body: preferences, old: null,
    note: 'Preferences: Start page (Home, My Work, Calendar), Date format (DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD), Time format (12 or 24 hour), Week starts on (Monday or Sunday) from shared index.ts:1396-1406.' },
];
