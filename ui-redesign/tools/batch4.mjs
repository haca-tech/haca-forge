// Phase B · Batch 4: Chat, Notifications, Reports, Published, Admin (3 tabs), sign-in and
// password pages (light glass), and one set of empty / loading / error / no-access states.
import { ic, dot, BRAND, CAL } from './lib.mjs';
import { pager } from './batch1.mjs';

const chip = (tone, text) => `<span class="chip ${tone}">${text}</span>`;
const ini = (name) => name.split(' ').map((w) => w[0]).join('').slice(0, 2);
const av = (name, size = 'sm') => `<span class="avatar ${size}">${ini(name)}</span>`;
const sel = (label, value, cls = '') => `<label class="field ${cls}"><span>${label}</span><span class="select">${value} ${ic('chevron')}</span></label>`;
const search = (ph, cls = '') => `<label class="field grow ${cls}"><span>Search</span><span class="input">${ic('search')}${ph}</span></label>`;
const badge = (role, title) => `<span class="badge ${role}">${title}</span>`;

// ── Chat ────────────────────────────────────────────────────────────────────
// [kind, name, sub (role display title, never a raw key), time, preview, unread, muted]
const CH = {
  team: [['g', 'General', '', '10:42', 'Sara: Posting schedule for next week is up', 0]],
  groups: [
    ['g', 'Admissions 2027 campaign', '', '16:20', 'Riya shared Admissions open 2027 reel · v2', 3],
    ['g', 'Shoot crew', '', '12:05', 'Vishnu: Call time 8:30 at the auditorium', 0, true],
    ['g', 'Design reviews', '', 'Yesterday', 'Neha: Carousel v2 is in Review Hub', 0],
  ],
  dms: [
    ['p', 'Rahul Varma', 'Creative Manager', '15:02', 'Can you check the end card timing?', 1],
    ['p', 'Fathima Rasheed', 'Marketing Growth Manager', 'Yesterday', 'Thanks, approved the plan rows', 0],
    ['p', 'Riya Thomas', 'Video Editor', 'Wed', 'Uploading the revised cut now', 0],
  ],
};
const crow = ([k, n, sub, t, pv, un, muted], cur) => `<a class="crow" href="#"${cur ? ' aria-current="true"' : ''}><span class="chav${k === 'p' ? ' p' : ''}">${k === 'p' ? ini(n) : ic('users')}</span><span class="b"><span class="top"><b>${n}</b><span class="num">${t}</span></span><span class="pv"><span>${pv}</span>${muted ? `<span title="Muted">${ic('bell')}</span>` : ''}${un ? `<span class="unread num" aria-label="${un} unread">${un}</span>` : ''}</span>${sub ? `<span class="meta" style="font-size:12px">${sub}</span>` : ''}</span></a>`;
const chatList = (cur) => `<aside class="chat-list" aria-label="Conversations">
            <div class="head"><h2>Team Chat</h2><button class="icon-btn" aria-label="New group">${ic('plus')}</button></div>
            <div class="srch"><span class="input">${ic('search')}Search chats</span></div>
            <nav aria-label="Chat list">
              <h3>Team</h3>${CH.team.map((c) => crow(c, cur === c[1])).join('')}
              <h3>Groups (3)</h3>${CH.groups.map((c) => crow(c, cur === c[1])).join('')}
              <h3>Direct messages</h3>${CH.dms.map((c) => crow(c, cur === c[1])).join('')}
              <h3>Archived (1)</h3>
            </nav>
          </aside>`;
const msg = (who, role, time, body, { mine = false, reacts = '', card = '' } = {}) => `<div class="msg${mine ? ' mine' : ''}">${mine ? '' : av(who)}<div class="b"><div class="who">${mine ? '' : `<b>${who}</b><span>${role}</span>`}<span class="num">${time}</span></div>${body ? `<div class="bubble">${body}</div>` : ''}${card}${reacts ? `<div class="reacts">${reacts}</div>` : ''}</div></div>`;
const mediaCard = `<div class="mcard"><div class="thumb"><span class="kind">Video deliverable</span><span class="play" aria-hidden="true">${ic('play')}</span></div><div class="cb"><b>Admissions open 2027 reel · Edit v2</b><span class="row2">${av('Riya Thomas')}Riya Thomas${dot}Approved</span><span style="display:flex;gap:var(--s-2)"><a class="btn btn-secondary" href="#">${ic('play')}Play</a><a class="btn btn-ghost" href="#">${ic('download')}Download</a></span></div></div>`;
const thread = ({ readOnly = false } = {}) => `<section class="thread" aria-label="Conversation">
            <header><a class="icon-btn m-only" href="#" aria-label="Back to all chats">${ic('back')}</a><span class="chav">${ic('users')}</span><span class="t"><b>Admissions 2027 campaign</b><span>8 members</span></span><button class="icon-btn" aria-label="Search messages">${ic('search')}</button><button class="icon-btn" aria-label="Chat info">${ic('info')}</button></header>
            <div class="pinbar">${ic('flag')}<span><b style="color:var(--ink);font-weight:600">Pinned:</b> Admissions reel goes live on Mon 28 Dec, 18:00.</span></div>
            <div class="msgs">
              <span class="daysep" role="separator">Today</span>
              ${msg('Rahul Varma', 'Creative Manager', '14:55', 'v1 notes are in Review Studio: logo flash at 0:04, classroom shot a little dark, hold the end card one more second.')}
              ${msg('Riya Thomas', 'Video Editor', '16:12', 'All three fixed. Sharing v2 here for the team.', { card: '' })}
              ${msg('Riya Thomas', 'Video Editor', '16:20', '', { card: mediaCard, reacts: '<span>👍 3</span><span>🎉 1</span>' })}
              ${msg('Sara Menon', 'SM Manager', '16:31', 'Looks great. <span class="mention">@Fathima Rasheed</span> can we keep the Monday 18:00 slot?', { mine: !readOnly })}
              ${msg('Fathima Rasheed', 'Marketing Growth Manager', '16:40', 'Yes, Monday 18:00 stays. Thanks all.')}
            </div>
            ${readOnly ? `<div class="ro-bar">${ic('eye')}<span>You can read Team Chat. Sending messages, reactions and pins is not part of your role.</span></div>` : `<div class="composer"><div class="box"><button class="icon-btn" aria-label="Attach files">${ic('upload')}</button><span class="ph">Message Admissions 2027 campaign</span><button class="icon-btn" aria-label="Add emoji">☺</button><button class="btn btn-primary" aria-label="Send message">${ic('send')}</button></div><span class="hint">Enter to send · Shift + Enter for a new line · up to 5 attachments</span></div>`}
          </section>`;
const chatThread = () => `        <div class="chat on-thread">
          ${chatList('Admissions 2027 campaign')}
          ${thread()}
        </div>`;
const chatListPage = () => `        <div class="chat on-list">
          ${chatList('')}
          <section class="thread" aria-label="Conversation"><div class="state" style="margin:auto">${'<span class="ico">' + ic('chat') + '</span>'}<h2>Pick a conversation</h2><p>Choose a team chat, group or person on the left.</p></div></section>
        </div>`;
const chatReadOnly = () => `        <div class="chat on-thread">
          ${chatList('Admissions 2027 campaign')}
          ${thread({ readOnly: true })}
        </div>`;

// ── Notifications ───────────────────────────────────────────────────────────
const N = [
  ['Today', [
    ['edit', 'Changes requested: Campus tour reel · Script', 'Rahul Varma: "Open on the student, not the building." Cause: Brief unclear.', '15:10', true],
    ['chat', 'Rahul Varma mentioned you in Admissions 2027 campaign', '"@Anjali Krishnan can the hook be under 3 seconds?"', '14:58', true],
    ['check', 'Step unlocked: Parent meet invite · Content', 'Your step is ready to start. Due Wed 31 Dec.', '09:30', false],
  ]],
  ['Yesterday', [
    ['clock', 'Due tomorrow: Campus tour reel · Script', 'Deadline reminder, 24 hours before your due date.', '09:00', false],
    ['done', 'Approved: Student testimonial: Aswathy · Script', 'Rahul Varma approved version 2.', '17:42', false],
  ]],
  ['Wednesday 23 December', [
    ['userplus', 'New step assigned: Student testimonial: Rahul · Script', 'Sara Menon assigned you. Unlocks when Content is approved.', '11:20', false],
  ]],
];
const nItem = ([icon, t, d, when, unread]) => `<li class="nitem${unread ? ' unread' : ''}"><span class="kind">${ic(icon)}</span><div class="b"><b>${t}</b><p>${d}</p><span class="meta">${unread ? '<span class="ntag">Unread</span>' : ''}<span class="num">${when}</span><a href="#" style="color:var(--ink);font-weight:500;text-decoration:underline;text-underline-offset:3px">Open</a></span></div><span class="end">${unread ? `<button class="icon-btn" aria-label="Mark as read">${ic('check')}</button>` : ''}<button class="icon-btn" aria-label="Delete notification">${ic('trash')}</button></span></li>`;
const notifTabs = `<nav class="page-tabs" role="tablist" aria-label="Notification filters"><a href="#" role="tab" aria-selected="true">All</a><a href="#" role="tab">Unread <span class="n">(2)</span></a><a href="#" role="tab">Tasks and deadlines</a><a href="#" role="tab">Requests</a><a href="#" role="tab">Mentions</a></nav>`;
const notifications = () => `        <div class="page-head">
          <div><h1>Notifications</h1><p>2 unread. Handoffs, reviews, deadlines and mentions.</p></div>
          <div class="toolbar"><a class="btn btn-secondary" href="#">${ic('check')}Mark all as read</a><a class="btn btn-ghost" href="#">${ic('settings')}Preferences</a></div>
        </div>
        ${notifTabs}
        ${N.map(([day, items]) => `<h2 class="nday">${day}</h2><section class="card"><ul class="nlist">${items.map(nItem).join('')}</ul></section>`).join('\n        ')}
        <div class="pager" style="padding:var(--s-4) 0" aria-live="polite"><span>Showing 6 of 41</span><button class="btn btn-secondary" type="button">Load more</button></div>`;

// ── Reports ─────────────────────────────────────────────────────────────────
const DELAYS = [['Delayed by previous step', 9], ['Brief unclear', 5], ['Technical issue', 3], ['Leave / personal', 2], ['Other urgent work', 2], ['Other', 1]];
const BYCAL = [['SM', 42, 40, 36, 31, 5, 6], ['Ads', 18, 18, 15, 12, 3, 3], ['Sales', 22, 20, 17, 15, 2, 5], ['A&amp;M', 12, 12, 10, 9, 1, 2]];
const WORKS = [
  ['Admissions open 2027 reel', 'Ads', 'Reel', '28 Dec', 'Edit · waiting for approval', '—', 1],
  ['Exam tips carousel', 'SM', 'Carousel', '29 Dec', 'Design · in progress', '—', 1],
  ['Scholarship test poster', 'Sales', 'Static post', '30 Dec', 'Content · overdue 2 days', 'Brief unclear', 2],
  ['Faculty spotlight: Dr. Anitha', 'SM', 'Reel', '31 Dec', 'Shoot · in progress', '—', 0],
  ['Placement results 2026', 'Sales', 'Reel', '2 Jan', 'Edit · in progress', '—', 0],
];
const reports = () => `        <div class="page-head">
          <div><h1>Reports</h1><p>How the plan went: totals, delays and every work. Figures for the team and calendars, never a ranking of people.</p></div>
          <div class="toolbar"><a class="btn btn-secondary" href="#">${ic('download')}Download PDF</a><a class="btn btn-ghost" href="#">${ic('file')}Export CSV</a></div>
        </div>
        <div class="filters">
          <div class="field"><span>Period</span><span class="seg" role="group" aria-label="Period"><a href="#">Weekly</a><a href="#" aria-pressed="true">Monthly</a><a href="#">Yearly</a></span></div>
          ${sel('Month', 'December 2026')}
          ${sel('Calendar', 'All calendars')}
          ${sel('Person', 'Everyone')}
        </div>
        <div class="kpis">
          <div class="card kpi"><span class="label">Planned</span><span class="value num">94</span><span class="sub">works this month</span></div>
          <div class="card kpi"><span class="label">Completed</span><span class="value num">78</span><span class="sub">posted or handed over</span></div>
          <div class="card kpi"><span class="label">Pending</span><span class="value num">16</span><span class="sub">still open</span></div>
          <div class="card kpi"><span class="label">Late / overdue now</span><span class="value num" style="color:var(--danger)">4</span><span class="sub">works overdue today</span></div>
        </div>
        <div class="grid-2" style="margin-top:var(--s-5)">
          <section class="card" aria-labelledby="h-why"><div class="card-head"><h2 id="h-why">Why delays happened</h2><span class="n">Late or overdue steps, by cause</span></div>
            <ul class="hbars">${DELAYS.map(([c, n]) => `<li><a href="#" style="color:var(--text)">${c}</a><span class="meter"><i style="width:${(n / 9) * 100}%"></i></span><b class="num" style="color:var(--ink)">${n}</b></li>`).join('')}</ul></section>
          <section class="card table-wrap" aria-labelledby="h-bycal" style="display:block"><div class="card-head"><h2 id="h-bycal">By calendar</h2></div>
            <table class="table"><thead><tr><th>Calendar</th><th>Planned</th><th>Approved</th><th>Completed</th><th>On time</th><th>Late</th><th>Pending</th></tr></thead><tbody>
            ${BYCAL.map(([c, ...v]) => `<tr><td>${CAL[c === 'A&amp;M' ? 'am' : c.toLowerCase()]}</td>${v.map((x) => `<td class="num">${x}</td>`).join('')}</tr>`).join('')}
            </tbody></table></section>
        </div>
        <section class="card" aria-labelledby="h-works" style="margin-top:var(--s-5)">
          <div class="card-head"><h2 id="h-works">Works</h2><span class="n num">94</span><span class="end">${sel('Sort', 'Publish date, earliest first')}</span></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>Topic</th><th>Calendar</th><th>Type</th><th>Publish date</th><th>Current or stuck step</th><th>Root cause</th><th>Reworks</th></tr></thead><tbody>
            ${WORKS.map(([t, c, ty, d, st, rc, rw]) => `<tr><td class="t"><a href="#">${t}</a></td><td>${CAL[c === 'A&amp;M' ? 'am' : c.toLowerCase()]}</td><td>${ty}</td><td class="num">${d}</td><td${st.includes('overdue') ? ' class="overdue"' : ''}>${st.includes('overdue') ? ic('clock') : ''}${st}</td><td>${rc}</td><td class="num">${rw}</td></tr>`).join('')}
          </tbody></table></div>
          <div class="m-rows m-only" style="padding:var(--s-3)">${WORKS.slice(0, 3).map(([t, c, ty, d, st]) => `<a class="card" href="#" style="padding:var(--s-3);display:flex;flex-direction:column;gap:4px"><b style="color:var(--ink);font-weight:600">${t}</b><span class="meta">${c} · ${ty} · ${d}</span><span${st.includes('overdue') ? ' class="overdue"' : ''}>${st}</span></a>`).join('')}</div>
          ${pager('Showing 25 of 94', 'publish date', true)}
        </section>`;

// ── Published ───────────────────────────────────────────────────────────────
const PUB = [
  ['Open house invite', 'Reel', 'SM', '24 Dec', 'Instagram', '#3b4a63', '#1b2230'],
  ['New Year greeting', 'Static post', 'SM', '24 Dec', 'Facebook', '#6b4a2f', '#2a1c12'],
  ['Annual day highlights', 'Reel', 'A&amp;M', '22 Dec', 'YouTube', '#2f5a4a', '#13241d'],
  ['Placement drive 2026', 'Carousel', 'Sales', '20 Dec', 'LinkedIn', '#3d3f6b', '#191a2e'],
  ['Scholarship results', 'Static post', 'Sales', '19 Dec', 'Instagram', '#5a2f4a', '#24121d'],
  ['Campus tour: library', 'Reel', 'Ads', '18 Dec', 'Instagram', '#2f4a5a', '#121d24'],
  ['Exam week tips', 'Story', 'SM', '16 Dec', 'Instagram', '#4a5a2f', '#1d2412'],
  ['Faculty spotlight: Prof. Ravi', 'Reel', 'SM', '15 Dec', 'Facebook', '#5a4a2f', '#241d12'],
];
const published = () => `        <div class="page-head">
          <div><h1>Published</h1><p>What went live and what was handed over.</p></div>
          <div class="toolbar"><span class="seg" role="group" aria-label="View"><a href="#" aria-pressed="true">${ic('grid')}Grid</a><a href="#">${ic('list')}List</a></span></div>
        </div>
        <nav class="page-tabs" role="tablist" aria-label="Posted or handed over"><a href="#" role="tab" aria-selected="true">Posted <span class="n">(36)</span></a><a href="#" role="tab">Handed over <span class="n">(9)</span></a></nav>
        <div class="filters">
          <div class="field"><span>Month</span><span class="monthnav" role="group" aria-label="Month"><button class="icon-btn" aria-label="Previous month">${ic('back')}</button><b>December 2026</b><button class="icon-btn" aria-label="Next month">${ic('right')}</button></span></div>
          ${sel('Calendar', 'All calendars')}
          ${sel('Type', 'All types')}
          ${search('Search topics')}
        </div>
        <ul class="pubgrid" aria-label="Posted work">
          ${PUB.map(([t, ty, c, d, pl, g1, g2]) => `<li class="pcard"><a class="pic" href="#" style="--g1:${g1};--g2:${g2}"><span class="plat">${pl}</span>${t}</a><div class="cb"><b>${t}</b><span>${ty}${dot}${CAL[c === 'A&amp;M' ? 'am' : c.toLowerCase()]}${dot}<span class="num">${d}</span></span><a href="#" style="color:var(--ink);font-weight:500;display:inline-flex;gap:4px;align-items:center;min-height:44px">${ic('external')}Open live post</a></div></li>`).join('\n          ')}
        </ul>
        <div class="pager" style="padding:var(--s-4) 0" aria-live="polite"><span>Showing 8 of 36 <span class="meta">· newest first</span></span><button class="btn btn-secondary" type="button">Load more</button></div>`;

// ── Admin (one menu item, three tabs) ───────────────────────────────────────
const adminTabs = (a) => `<nav class="page-tabs" role="tablist" aria-label="Admin sections"><a href="#" role="tab" aria-selected="${a === 'req'}">Access requests <span class="n">(3)</span></a><a href="#" role="tab" aria-selected="${a === 'acc'}">Access and approvals</a><a href="#" role="tab" aria-selected="${a === 'live'}">Live status</a></nav>`;
const adminHead = (p) => `        <div class="page-head"><div><h1>Admin</h1><p>${p}</p></div></div>`;
const REQ = [
  ['Aditya Menon', 'aditya.menon@haca.example', 'Video Editor', 'Production', 'Executive', 'Joining the production team in January to edit reels.', '26 Dec'],
  ['Shruthi Nair', 'shruthi.nair@haca.example', 'Writer', 'Content', 'Executive', 'New content writer for the Malayalam scripts.', '25 Dec'],
  ['Kevin Joseph', 'kevin.joseph@haca.example', 'None specified', 'Marketing', 'Viewer', 'Board member, wants to follow the plan.', '23 Dec'],
];
const adminRequests = () => `${adminHead('Who can use Team-Space, and who is using it now.')}
        ${adminTabs('req')}
        <div class="filters">${search('Name or email')}${sel('Department', 'All departments')}<span class="toolbar" style="margin-left:auto;align-self:flex-end"><a class="btn btn-secondary" href="#">${ic('check')}Approve selected (2)</a></span></div>
        <section class="card">
          ${REQ.map(([n, e, j, d, r, why, when], i) => `<div class="lsrow"${i === 0 ? ' style="border-top:0"' : ''}><span class="chk${i < 2 ? ' on' : ''}" aria-label="Select ${n}"></span>${av(n, 'md')}<span class="b"><a href="#">${n}</a><span>${e} · ${j} · ${d} · asks for ${r}</span><span style="color:var(--text);font-size:var(--fs-14);margin-top:4px">“${why}”</span></span><span class="toolbar"><span class="meta num hide-phone">${when}</span><a class="btn btn-ghost" href="#">Ask for info</a><a class="btn btn-secondary" href="#" style="color:var(--danger)">Reject</a><a class="btn btn-primary" href="#">${ic('check')}Approve</a></span></div>`).join('\n          ')}
          ${pager('Showing 3 of 3', 'oldest first', false)}
        </section>`;
const rejectModal = `<div class="scrim">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="rj-title">
      <header><div><h2 id="rj-title">Reject Kevin Joseph's request?</h2><p>kevin.joseph@haca.example · asked for Viewer</p></div><button class="icon-btn" aria-label="Close">${ic('x')}</button></header>
      <div class="mbody">
        <div class="alert-box danger" role="alert">${ic('alert')}<p>Please enter a rejection reason.</p></div>
        <label class="field"><span>Rejection reason <span class="req">*</span></span><span class="textarea error" style="min-height:88px;color:var(--muted)">Explain why this request is not approved...</span><span class="help">Kevin sees this reason if they try to sign in.</span></label>
      </div>
      <footer><a class="btn btn-secondary" href="#">Cancel</a><a class="btn btn-danger" href="#">Reject request</a></footer>
    </div>
  </div>`;
const PPL = [
  ['Anjali Krishnan', 'Writer', 'executive', 'Executive', 'All calendars', 'Active', 'Today'],
  ['Fathima Rasheed', '—', 'growth_lead', 'Marketing Growth Manager', 'Sales, Ads', 'Active', 'Today'],
  ['Joseph Mathew', '—', 'viewer', 'Viewer', 'All calendars', 'Active', '22 Dec'],
  ['Rahul Varma', '—', 'creative_lead', 'Creative Manager', 'SM, A&amp;M', 'Active', 'Today'],
  ['Sara Menon', '—', 'sm_manager', 'SM Manager', 'All calendars', 'Active', 'Today'],
];
const adminAccess = () => `${adminHead('Who can do what, and who approves, reviews and posts on each calendar.')}
        ${adminTabs('acc')}
        <div class="chiprow" role="tablist" aria-label="Access sections" style="margin-bottom:var(--s-4)"><a class="fchip" aria-pressed="true" href="#">People and roles</a><a class="fchip" href="#">Calendar approvals</a><a class="fchip" href="#">History</a><a class="fchip" href="#">Role guide</a></div>
        <div class="filters">${search('Name')}${sel('Role', 'All roles')}${sel('Status', 'All statuses')}</div>
        <section class="card table-wrap"><table class="table"><thead><tr><th>Name</th><th>Job role</th><th>Role</th><th>Calendar limit</th><th>Status</th><th>Last active</th><th><span class="sr">Action</span></th></tr></thead><tbody>
          ${PPL.map(([n, j, r, rt, cal, st, la]) => `<tr><td class="t"><span class="owner">${av(n)}<a href="#">${n}</a></span></td><td>${j}</td><td>${badge(r, rt)}</td><td>${cal}</td><td>${chip('approved', st)}</td><td class="num">${la}</td><td style="text-align:right"><a class="btn btn-ghost" href="#">Edit access</a></td></tr>`).join('')}
        </tbody></table>${pager('Showing 5 of 13', 'by name', true)}</section>
        <div class="m-rows m-only">${PPL.slice(0, 4).map(([n, j, r, rt, cal]) => `<a class="card" href="#" style="padding:var(--s-4);display:flex;flex-direction:column;gap:6px"><span class="owner">${av(n)}<b style="color:var(--ink);font-weight:600">${n}</b></span><span style="display:flex;gap:6px;flex-wrap:wrap">${badge(r, rt)}<span class="meta">${cal}</span></span></a>`).join('')}</div>`;
const accessModal = `<div class="scrim">
    <div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="ac-title">
      <header><div><h2 id="ac-title">Edit access: Fathima Rasheed</h2><p>Marketing Growth Manager · Sales, Ads</p></div><button class="icon-btn" aria-label="Close">${ic('x')}</button></header>
      <div class="mbody">
        <div class="fgrid">${sel('Role', 'Marketing Growth Manager')}${sel('Status', 'Suspended', '')}</div>
        <div class="danger-zone"><header>${ic('alert')}<h2>This change removes access</h2><p>Check before you save</p></header>
          <div style="padding:var(--s-4) var(--s-5)" class="preview"><div><b>They will gain:</b><p class="meta" style="margin-top:4px">Nothing new.</p></div><div class="lose"><b>They will lose:</b><ul><li>Signing in to Team-Space</li><li>Approving plans and reviews on Sales and Ads</li><li>Team Chat</li></ul></div></div>
        </div>
        <label class="field"><span>Reason <span class="meta">(required, kept in History)</span></span><span class="textarea" style="min-height:64px;color:var(--ink)">On leave from 1 Jan to 31 Mar; access returns when back.</span></label>
      </div>
      <footer><a class="btn btn-secondary" href="#">Cancel</a><a class="btn btn-danger" href="#">Save access</a></footer>
    </div>
  </div>`;
const LIVE = [
  ['Rahul Varma', 'Creative Manager · Creative', 'Active · Review Hub', 'Online for 42 min', 'act'],
  ['Riya Thomas', 'Video Editor · Production', 'Active · Work', 'Online for 1 h 10 min · 2 tabs', 'act'],
  ['Sara Menon', 'SM Manager · Social Media', 'Away · portal open in the background, last active 6 min ago', 'Online for 2 h 05 min', ''],
  ['Neha Suresh', 'Graphic Designer · Design', 'Last seen 3 hours ago', '', ''],
  ['Kevin Joseph', 'Viewer · Marketing', 'Has not signed in yet', '', ''],
];
const FEED = [['Riya Thomas', 'submitted', 'Admissions open 2027 reel · Edit', 'Waiting for approval', '16:10'], ['Rahul Varma', 'signed in', '', '', '15:58'], ['Sara Menon', 'approved plan rows in', 'SM · January 2027', '', '15:20'], ['Arun Nair', 'changed the role of', 'Deepak Joseph', 'Executive', '11:05']];
const adminLive = () => `${adminHead('Who is on the portal right now, and what has happened recently.')}
        ${adminTabs('live')}
        <div class="kpis">
          <div class="card kpi"><span class="label">Active now</span><span class="value num">2</span><span class="sub">portal open and in use</span></div>
          <div class="card kpi"><span class="label">Away</span><span class="value num">1</span><span class="sub">open in a background tab</span></div>
          <div class="card kpi"><span class="label">Offline</span><span class="value num">10</span><span class="sub">not on the portal</span></div>
          <div class="card kpi"><span class="label">Seen today</span><span class="value num">8</span><span class="sub">of 13 people</span></div>
        </div>
        <div class="grid-2" style="margin-top:var(--s-5)">
          <section class="card" aria-labelledby="h-ppl"><div class="card-head"><h2 id="h-ppl">People</h2><span class="end"><span class="seg" role="tablist" aria-label="Show"><a href="#" aria-pressed="true">Online 3</a><a href="#">Offline 10</a><a href="#">Everyone 13</a></span></span></div>
            ${LIVE.map(([n, r, s, o, act]) => `<div class="lsrow">${av(n, 'md')}<span class="b"><a href="#">${n}</a><span>${r}</span></span><span class="st"><b class="${act}">${s.split(' · ')[0].startsWith('Active') ? 'Active now' : s.split(',')[0].split(' · ')[0]}</b><span>${s.includes(' · ') ? s.split(' · ').slice(1).join(' · ') : ''}${o ? (s.includes(' · ') ? ' · ' : '') + o : ''}</span></span><button class="icon-btn" aria-label="Show activity of ${n}">${ic('history')}</button></div>`).join('')}
          </section>
          <section class="card" aria-labelledby="h-feed"><div class="card-head"><h2 id="h-feed">Recent activity</h2></div>
            <div class="chiprow" style="padding:var(--s-3) var(--s-5)"><a class="fchip" aria-pressed="true" href="#">All</a><a class="fchip" href="#">Sign-ins</a><a class="fchip" href="#">Work</a><a class="fchip" href="#">Plans</a><a class="fchip" href="#">People</a></div>
            <ul class="feed">${FEED.map(([w, a, t, to, when]) => `<li>${av(w)}<span class="b"><b>${w}</b> ${a} ${t ? `<a href="#" style="color:var(--ink);text-decoration:underline;text-underline-offset:3px">${t}</a>` : ''}${to ? ` → ${to}` : ''}</span><span class="w num">${when}</span></li>`).join('')}</ul>
          </section>
        </div>`;

// ── Auth pages (light glass, no app shell) ──────────────────────────────────
const authShell = (title, form) => `<!DOCTYPE html>
<html lang="en" data-direction="flat">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title} · Team-Space</title>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../../design-system/tokens.css">
<link rel="stylesheet" href="../mockup.css">
</head>
<body>
  <main class="auth">
    <div class="auth-card">
      <div class="auth-side">
        <img src="${BRAND}/haca-teamspace-lockup.png" alt="HACA Team-Space" width="220" height="24">
        <h2>Plan, make, review and post, in one place.</h2>
        <p>The marketing team's workspace for calendars, content steps and reviews.</p>
        <ul><li>${ic('calendar')}Monthly calendars and plans</li><li>${ic('film')}Every step from script to post</li><li>${ic('review')}Reviews with comments on the work itself</li></ul>
      </div>
      <form class="auth-form">
${form}
      </form>
    </div>
  </main>
</body>
</html>
`;
const pwInput = (label, val, err = false) => `<label class="field"><span>${label}</span><span class="input filled${err ? ' error' : ''}">${ic('lock')}${val}<span style="margin-left:auto" aria-label="Show password">${ic('eye')}</span></span></label>`;
const signIn = () => authShell('Sign in', `        <h1>Welcome back</h1>
        <p>Sign in with your work email to open your dashboard.</p>
        <div class="alert-box danger" role="alert">${ic('alert')}<p><span class="tt">Couldn't sign in</span>Invalid email or password</p></div>
        <label class="field"><span>Email</span><span class="input filled">${ic('mail')}anjali.krishnan@haca.example</span></label>
        ${pwInput('Password', '••••••••', true)}
        <a class="btn btn-primary" href="#">Sign in</a>
        <div class="links"><a href="#">Forgot password?</a><a href="#">Request access</a></div>`);
const forgot = () => authShell('Reset password', `        <h1>Reset password</h1>
        <p>We'll email you a link to set a new password.</p>
        <div class="alert-box ok" role="status">${ic('done')}<p>If an active account exists with this email address, a password reset link has been dispatched.</p></div>
        <label class="field"><span>Account email</span><span class="input filled">${ic('mail')}anjali.krishnan@haca.example</span></label>
        <a class="btn btn-primary" href="#">Send reset link</a>
        <div class="links"><a href="#">Back to sign in</a></div>`);
const setPw = () => authShell('Set password', `        <h1>Set your password</h1>
        <p>Choose a password to finish setting up your account.</p>
        <div class="acct">${ic('shield')}<span><b>Aditya Menon</b><span>aditya.menon@haca.example</span></span></div>
        <div class="alert-box danger" role="alert">${ic('alert')}<p>Password must contain at least one uppercase letter (A-Z).</p></div>
        ${pwInput('New password', 'teamspace2027', true)}
        ${pwInput('Confirm password', 'teamspace2027')}
        <ul class="reqs" aria-label="Password requirements"><li class="ok">${ic('done')}At least 8 characters</li><li>${ic('x')}At least one uppercase letter (A-Z)</li><li class="ok">${ic('done')}At least one number (0-9)</li><li class="ok">${ic('done')}Passwords match</li></ul>
        <a class="btn btn-primary" href="#">Save password and continue</a>`);
const resetExpired = () => authShell('Reset password', `        <div class="state" style="padding:var(--s-6) 0">
          <span class="ico err">${ic('alert')}</span>
          <h2>Invalid or expired link</h2>
          <p>Activation link is invalid or has expired.</p>
          <p>Reset links work once and expire. Ask for a new one from the sign-in page.</p>
          <div class="acts"><a class="btn btn-primary" href="#">Request a new link</a><a class="btn btn-secondary" href="#">Back to sign in</a></div>
        </div>`);

// ── States ──────────────────────────────────────────────────────────────────
const stateLoading = () => `        <div class="page-head"><div><h1>Review Hub</h1><p>Things waiting for your decision.</p></div></div>
        <nav class="page-tabs" role="tablist" aria-label="Review Hub tabs"><a href="#" role="tab" aria-selected="true">Work reviews</a><a href="#" role="tab">Calendar approvals</a><a href="#" role="tab">Pause requests</a><a href="#" role="tab">Sent back</a></nav>
        <section class="card table-wrap" aria-busy="true" aria-label="Loading reviews">
          <table class="table"><thead><tr><th>Work · step</th><th>Calendar</th><th>Submitted by</th><th>Version</th><th>Waiting</th><th>Due</th></tr></thead><tbody>
          ${[220, 180, 240, 200, 160, 210].map((w) => `<tr><td><span class="sk" style="width:${w}px"></span></td><td><span class="sk chip"></span></td><td><span style="display:flex;gap:8px;align-items:center"><span class="sk av"></span><span class="sk" style="width:90px"></span></span></td><td><span class="sk" style="width:24px"></span></td><td><span class="sk" style="width:70px"></span></td><td><span class="sk" style="width:56px"></span></td></tr>`).join('')}
          </tbody></table>
        </section>
        <div class="m-rows m-only" aria-busy="true">${[1, 2, 3].map(() => '<div class="card" style="padding:var(--s-4);display:flex;flex-direction:column;gap:10px"><span class="sk h20" style="width:80%"></span><span class="sk" style="width:60%"></span><span class="sk chip"></span></div>').join('')}</div>`;
const stateError = () => `        <div class="page-head"><div><h1>Reports</h1><p>How the plan went: totals, delays and every work.</p></div></div>
        <section class="card"><div class="state" role="alert">
          <span class="ico err">${ic('alert')}</span>
          <h2>Couldn't load the report</h2>
          <p>The server didn't answer. Nothing was changed. Check your connection and try again.</p>
          <div class="acts"><a class="btn btn-primary" href="#">${ic('refresh')}Try again</a></div>
          <code>Error 503 · reports</code>
        </div></section>`;
const stateEmpty = () => `        <div class="page-head"><div><h1>Notifications</h1><p>Handoffs, reviews, deadlines and mentions.</p></div><div class="toolbar"><a class="btn btn-ghost" href="#">${ic('settings')}Preferences</a></div></div>
        ${notifTabs.replace('Unread <span class="n">(2)</span>', 'Unread')}
        <section class="card"><div class="state">
          <span class="ico">${ic('bell')}</span>
          <h2>You're all caught up</h2>
          <p>New handoffs, review decisions, deadlines and mentions will show here.</p>
          <div class="acts"><a class="btn btn-secondary" href="#">Open My Work</a></div>
        </div></section>`;
const stateNoAccess = () => `        <section class="card"><div class="state">
          <span class="ico">${ic('lock')}</span>
          <h2>Team isn't part of your role</h2>
          <p>The Team pages are for managers and the Admin. You can see your own work, profile and ratings in My Work and My profile.</p>
          <div class="acts"><a class="btn btn-primary" href="#">Go to My Work</a><a class="btn btn-secondary" href="#">Open my profile</a></div>
          <code>/team</code>
        </div></section>`;

const ADMIN_ROUTE = 'Admin is one menu item with three tabs. Old URLs keep working and redirect to their tab: <code>/admin/access-requests</code> → <code>/admin?tab=requests</code>, <code>/settings/access</code> → <code>/admin?tab=access</code>, <code>/admin/live</code> → <code>/admin?tab=live</code>. <code>/admin/users</code> still redirects to <code>/team</code>.';
const ME = { counts: { review: 1 }, bell: 5 };
export const BATCH4 = [
  { file: 'sm_manager-chat-list', role: 'sm_manager', active: '', title: 'Team Chat', bell: 4, counts: { review: 2 }, body: chatListPage, old: 'admin_chat',
    note: 'Chat list (phone screen 1 of 2). Sections as the code: Team, Groups (n), Direct messages, Archived (ChatPage.tsx:1341-1385). Each row: name, time, preview, unread count, muted bell. DM rows show the role display title (fix: the code falls back to the raw key such as "growth_lead", ChatPage.tsx:704, 1201, 1431). No presence dots. New group needs chat.group.create.' },
  { file: 'sm_manager-chat-thread', role: 'sm_manager', active: '', title: 'Admissions 2027 campaign', bell: 4, counts: { review: 2 }, body: chatThread, old: 'admin_chat_id', back: 'Team Chat', phoneChrome: false,
    note: 'Thread (phone screen 2 of 2, back to the list). Pinned message bar, day separators, @mention, reactions, the share-to-chat media card (MediaCardPlayer.tsx: Video deliverable, title, owner, Play, Download; the owner can Unshare), composer with attach (up to 5), emoji, send, and the Enter hint (ChatPage.tsx:1674, 1720). Chat info (members, media, pinned, mute) opens from the info button; not drawn.' },
  { file: 'creative_head-chat-readonly', role: 'creative_head', active: '', title: 'Admissions 2027 campaign', bell: 2, counts: {}, body: chatReadOnly, old: null, back: 'Team Chat', phoneChrome: false,
    note: 'Read-only chat: Marketing Head and Production Head hold chat.read, not chat.use (shared SYSTEM_ROLES; chat routes.js:76-105). The composer becomes a note. BUG: the code\'s note says "Executives have read-only access in team channels." (ChatPage.tsx:1572-1575) and is keyed on isReadOnly, so it is shown to these two roles, not to Executives. Executives have chat.use and post normally. The Viewer has no chat at all (no menu item; route guard App.tsx:590).' },
  { file: 'executive-notifications', role: 'executive', active: 'notifications', title: 'Notifications', ...ME, body: notifications, old: 'admin_notifications',
    note: 'Grouped by day (redesign; the code shows a date on each item). Unread: tinted row, left bar and the word "Unread", never colour alone. Tabs from the code: All, Unread, Tasks and deadlines, Requests, Mentions. Mark all as read, Mark as read, Delete, Preferences (links to Settings · Notifications; today it opens /settings). Paging: 20 numbered pages today → 25 + Load more. BUG: a failed load is swallowed and shows as an empty list (NotificationsPage.tsx:38).' },
  { file: 'creative_lead-reports', role: 'creative_lead', active: 'reports', title: 'Reports', bell: 6, counts: { review: 13 }, body: reports, old: 'admin_reports',
    note: 'Reports (reportKit.tsx): period, calendar, person filter (names only); Planned, Completed, Pending, Late / overdue now; Why delays happened (DELAY_REASONS, shared index.ts:2352); By calendar; Works with its sort options (publish date, most days late, most reworks: works, never people). "No totals per person" (reportKit.tsx:33). Works paging 50 numbered pages today → 25 + Load more. Downloads: PDF and CSV.' },
  { file: 'sm_manager-published', role: 'sm_manager', active: 'published', title: 'Published', bell: 4, counts: { review: 2 }, body: published, old: 'admin_published',
    note: 'Published: Posted / Handed over tabs, month stepper, calendar, type, search, grid or list (PublishedPage.tsx). Card: picture, title, type, calendar, date, platform; open the live post. Numbered pages today → 25 + Load more. No counts per person.' },
  { file: 'admin-admin-requests', role: 'admin', active: 'admin', title: 'Admin', bell: 3, counts: { review: 4 }, body: adminRequests, old: 'admin_admin_access-requests', routeNote: ADMIN_ROUTE,
    note: 'Admin · Access requests (AccessRequestsPage.tsx): select and approve several ("Approve N access requests? Each person gets an onboarding invite."), Approve (choose final role, job role, department), Reject (reason required), Ask for info (question required).' },
  { file: 'admin-admin-requests-reject', role: 'admin', active: 'admin', title: 'Admin', bell: 3, counts: { review: 4 }, body: adminRequests, overlay: rejectModal, old: null,
    note: 'Reject in its error state, with the code\'s own words: "Rejection Reason *", placeholder "Explain why this request is not approved...", error "Please enter a rejection reason." (AccessRequestsPage.tsx:195, 636-646). VERIFY: whether the applicant sees the reason at sign-in (the login shows "Access rejected" with the server message, LoginPage.tsx:267).' },
  { file: 'admin-admin-access', role: 'admin', active: 'admin', title: 'Admin', bell: 3, counts: { review: 4 }, body: adminAccess, overlay: accessModal, old: 'admin_settings_access', routeNote: ADMIN_ROUTE,
    note: 'Admin · Access and approvals (AccessApprovalsPage.tsx): People and roles, Calendar approvals, History, Role guide. Edit access with the code\'s gain/lose preview ("They will lose:") and the required reason "(required, kept in History)"; a change that removes access is shown in a danger area and the save button turns red. You can\'t change your own role or status (line 348). History has "Restore this version" with its own confirm (line 690-692).' },
  { file: 'admin-admin-live', role: 'admin', active: 'admin', title: 'Admin', bell: 3, counts: { review: 4 }, body: adminLive, old: 'admin_admin_live', routeNote: ADMIN_ROUTE,
    note: 'Admin · Live status (LiveStatusPage.tsx): Active now, Away, Offline, Seen today as plain text and numbers; the code\'s coloured dots are removed. Each person: "Active · <page>", "Away · portal open in the background", "Last seen …", "Has not signed in yet", "Online for …". Recent activity with All, Sign-ins, Work, Plans, People.' },
  { file: 'public-sign-in', role: 'executive', title: 'Sign in', raw: signIn, old: 'public_login',
    note: 'Sign-in, light glass (approved for auth pages only). Error from the code: title "Couldn\'t sign in" and the server message "Invalid email or password" (auth/service.js:113; LoginPage.tsx:263-273). Other titles: Pending approval, Access rejected, Account suspended. Rate limit: "Too many login attempts. Please try again after 15 minutes." (auth/routes.js:28). Request access stays a second view.' },
  { file: 'public-forgot-password', role: 'executive', title: 'Reset password', raw: forgot, old: null,
    note: 'Forgot password (the "Reset password" view of the sign-in page, LoginPage.tsx:535-580) after sending: the code\'s neutral message, which never says whether the account exists (line 116).' },
  { file: 'public-set-password', role: 'executive', title: 'Set password', raw: setPw, old: 'public_set-password',
    note: 'Set password (invite and reset share /set-password, SetPasswordPage.tsx). Account shown, rules from the code with the live checklist, error "Password must contain at least one uppercase letter (A-Z)." (line 79). Server rule: 8+ characters, an uppercase letter, a number (shared index.ts:1355-1360). The page gets the same glass shell as sign-in (today it does not use AuthShell). Copy changes: "Set your password" for "Set Account Password", "Save password and continue" for "Save Password & Proceed".' },
  { file: 'public-reset-expired', role: 'executive', title: 'Reset password', raw: resetExpired, old: 'public_set-password_token_invalid',
    note: 'Expired or used link: the code\'s heading "Invalid or Expired Link" and message (SetPasswordPage.tsx:54, 134-136), with a direct "Request a new link" (opens Reset password) as well as Back to sign in.' },
  { file: 'state-loading-review-hub', role: 'creative_lead', active: 'review', title: 'Review Hub', bell: 6, counts: { review: 13 }, body: stateLoading, old: null,
    note: 'State · loading: skeleton rows the size of the final table, no spinner on first load, aria-busy (component-guidelines.md "Empty, loading and error states"). Replaces DataLoader / MatrixLoader on lists.' },
  { file: 'state-error-reports', role: 'creative_lead', active: 'reports', title: 'Reports', bell: 6, counts: { review: 13 }, body: stateError, old: null,
    note: 'State · error with retry: what happened, that nothing changed, one Try again; the technical code small and last. The same block replaces the per-page error boxes (for example TeamDirectoryPage "Failed to load directory").' },
  { file: 'state-empty-notifications', role: 'executive', active: 'notifications', title: 'Notifications', ...ME, body: stateEmpty, old: null,
    note: 'State · empty: says what will appear here and offers the next useful place. The code\'s text is "No notifications found / You\'re all caught up on your marketing operations."' },
  { file: 'state-noaccess-team', role: 'executive', active: '', title: 'Team', ...ME, body: stateNoAccess, old: null,
    note: 'State · no access: an Executive opening /team. Today the route shows "Page Not Found / The requested page is not accessible or does not exist." (RoleBoundary.tsx) and the API answers 404 on purpose (team/routes.js:10-19). Redesign: say plainly that the page is not part of the role and link to what is. VERIFY with the owner whether hiding the page\'s existence (404) is a requirement; if so keep the not-found wording with the same layout.' },
];
