// Phase B · Batch 2: Review Hub, Review Studio (video, design + approve, script + revision, shoot),
// and the five workspaces (Writing, Design, Shoot, Edit, Post). Flat SaaS direction.
import { ic, CAL, dot } from './lib.mjs';
import { pager } from './batch1.mjs';

const chip = (tone, text) => `<span class="chip ${tone}">${text}</span>`;
const av = (i) => `<span class="avatar sm">${i}</span>`;
const sel = (label, value) => `<label class="field"><span>${label}</span><span class="select">${value} ${ic('chevron')}</span></label>`;
const star = (on) => `<span class="s${on ? ' on' : ''}">${ic('star')}</span>`;

export const PEOPLE2 = {
  writer: { name: 'Anjali Krishnan', initials: 'AK', role: 'executive', title: 'Executive' },
  designer: { name: 'Neha Suresh', initials: 'NS', role: 'executive', title: 'Executive' },
  camera: { name: 'Vishnu Prasad', initials: 'VP', role: 'executive', title: 'Executive' },
  editor: { name: 'Riya Thomas', initials: 'RT', role: 'executive', title: 'Executive' },
};

// ── 1. Review Hub ───────────────────────────────────────────────────────────
const HUB = [
  ['Admissions open 2027 reel · Edit', CAL.ads, 'Riya Thomas', 'v2', 'Waiting 0 days', 'Due 29 Dec', true],
  ['Student testimonial: Aswathy · Script', CAL.sm, 'Anjali Krishnan', 'v1', 'Waiting 3 days', 'Due 28 Dec', false],
  ['Exam tips carousel · Design', CAL.sm, 'Neha Suresh', 'v2', 'Waiting 2 days', 'Due 28 Dec', false],
  ['Faculty spotlight: Dr. Anitha · Shoot', CAL.sm, 'Vishnu Prasad', 'v1', 'Waiting 2 days', 'Due 30 Dec', false],
  ['Placement results 2026 · Content', CAL.sales, 'Nikhil Das', 'v1', 'Waiting 1 day', 'Due 29 Dec', false],
  ['Scholarship test poster · Content', CAL.sales, 'Nikhil Das', 'v3', 'Waiting 1 day', 'Due 30 Dec', false],
  ['Campus tour reel · Script', CAL.ads, 'Anjali Krishnan', 'v1', 'Waiting today', 'Due 30 Dec', false],
  ['Parent meet invite · Content', CAL.am, 'Nikhil Das', 'v2', 'Waiting today', 'Due 31 Dec', false],
];
const reviewHub = () => `        <div class="page-head">
          <div><h1>Review Hub</h1><p>Things waiting for your decision.</p></div>
          <div class="toolbar"><a class="btn btn-primary" href="#">${ic('eye')}Open Review Studio</a></div>
        </div>
        <nav class="page-tabs" role="tablist" aria-label="Review Hub tabs">
          <span class="meta" style="align-self:center">To do</span>
          <a href="#" role="tab" aria-selected="true">Work reviews <span class="n">(13)</span></a>
          <a href="#" role="tab">Calendar approvals <span class="n">(2)</span></a>
          <a href="#" role="tab">Pause requests <span class="n">(1)</span></a>
          <a href="#" role="tab">Flagged, round 4 <span class="n">(1)</span></a>
          <span class="meta" style="align-self:center;border-left:1px solid var(--border);padding-left:var(--s-4)">To follow</span>
          <a href="#" role="tab">Sent back <span class="n">(3)</span></a>
          <a href="#" role="tab">History, last 30 days</a>
        </nav>
        <div class="filters">
          <label class="field grow"><span>Search</span><span class="input">${ic('search')}Title or name</span></label>
          ${sel('Calendar', 'All calendars')}
        </div>
        <section class="card table-wrap"><table class="table">
          <thead><tr><th>Work · step</th><th>Calendar</th><th>Submitted by</th><th>Version</th><th>Waiting</th><th>Due</th><th><span class="sr">Action</span></th></tr></thead>
          <tbody>
            ${HUB.map(([t, c, o, v, w, d, urgent]) => `<tr><td class="t"><a href="#">${t}</a>${urgent ? ' ' + chip('blocked', 'Urgent') : ''}</td><td>${c}</td><td><span class="owner">${av(o.split(' ').map((x) => x[0]).join(''))}${o}</span></td><td><span class="badge viewer">${v}</span></td><td class="num">${w}</td><td class="num" style="color:var(--text-2)">${d}</td><td style="text-align:right"><a class="btn btn-ghost" href="#">Review ${ic('arrow')}</a></td></tr>`).join('\n            ')}
          </tbody></table>
          ${pager('Showing 8 of 13', 'urgent first, then longest waiting', true)}
        </section>
        <div class="m-rows m-only">
          ${HUB.slice(0, 5).map(([t, c, o, v, w, d, urgent]) => `<a class="card" href="#" style="padding:var(--s-4);display:flex;flex-direction:column;gap:var(--s-2)"><b style="color:var(--ink);font-weight:600">${t}</b><span style="display:flex;gap:8px;color:var(--text-2);flex-wrap:wrap">${c}${dot}<span>${o}</span>${dot}<span>${v}</span></span><span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${urgent ? chip('blocked', 'Urgent') : ''}<b class="num" style="color:var(--ink);font-weight:600">${w}</b><span class="meta">${d}</span></span></a>`).join('\n          ')}
          <p class="meta" style="text-align:center">Showing 5 of 13</p><button class="btn btn-secondary" type="button">Load more</button>
        </div>`;

// ── Review Studio pieces ────────────────────────────────────────────────────
const studioHead = (title, who, ver, waited) => `        <nav class="crumbs"><a href="#">${ic('back')}Review Hub</a></nav>
        <div class="ws-head">
          <div><h1>${title}</h1>
            <div class="ws-meta"><span>${av(who.split(' ').map((x) => x[0]).join(''))}${who}</span><span>${ver}</span><span>${ic('clock')}${waited}</span></div></div>
          <div class="toolbar"><span class="qnav" aria-label="Review queue"><button class="icon-btn" aria-label="Previous submission">${ic('back')}</button><span>3 of 13</span><button class="icon-btn" aria-label="Next submission">${ic('right')}</button></span></div>
        </div>`;
const decideBar = (extra = '', approve = 'Approve') => `<div class="decide" role="region" aria-label="Decision">
          <span class="info k-hint"><span><kbd class="k">A</kbd> Approve</span><span><kbd class="k">R</kbd> Request revision</span><span><kbd class="k">C</kbd> Comment</span>${extra}</span>
          <span class="sp"></span>
          <a class="btn btn-secondary" href="#">${ic('edit')}Request revision</a>
          <a class="btn btn-primary" href="#">${ic('check')}${approve}</a>
        </div>`;
const sideTabs = (active) => `<div class="stabs" role="tablist">${[['comments', 'Comments'], ['brief', 'Brief'], ['outputs', 'Earlier outputs'], ['versions', 'Versions']].map(([k, l]) => `<a href="#" role="tab" aria-selected="${k === active}">${l}</a>`).join('')}</div>`;
const cmt = (n, who, tc, text, done) => `<div class="cmt"><span class="pinno${done ? ' done' : ''}">${done ? '✓' : n}</span><div class="b"><span class="who">${who}</span> ${tc ? `<span class="tc">${tc}</span>` : ''}<p>${text}</p></div></div>`;

// ── 2. Review Studio · Edit (video) ─────────────────────────────────────────
const studioVideo = () => `${studioHead('Admissions open 2027 reel · Edit', 'Riya Thomas', 'Version 2 · sent 26 Dec, 16:10', 'Waiting 0 days')}
        <div class="ws">
          <section class="viewer" aria-label="Video player">
            <div class="vtabs" role="tablist" aria-label="Versions"><a href="#" role="tab">v1</a><a href="#" role="tab" aria-selected="true">v2 · latest</a><span class="sp"></span><span class="vmeta">9:16 · 0:31</span></div>
            <div class="vstage"><div class="frame916"><span class="cap">Admissions for 2027 are open</span><span class="sub">haca.example/admissions</span></div></div>
            <div class="controls"><button class="icon-btn" aria-label="Play">${ic('play')}</button><span class="t">0:12 / 0:31</span>
              <div class="scrub" aria-label="Timeline with 3 comments"><span class="track"></span><span class="done" style="width:39%"></span><span class="mk" style="left:13%">1</span><span class="mk" style="left:45%">2</span><span class="mk" style="left:87%">3</span></div>
              <button class="btn btn-secondary" style="height:32px">${ic('plus')}Comment at 0:12</button></div>
          </section>
          <aside class="card">
            ${sideTabs('comments')}
            <div class="card-body">
              ${cmt(1, 'Rahul Varma', '0:04', 'The logo flashes for one frame before the cut. Trim it.')}
              ${cmt(2, 'Rahul Varma', '0:14', 'Classroom shot is a little dark. Lift the exposure.')}
              ${cmt(3, 'Rahul Varma', '0:27', 'Hold the end card for one more second so the link can be read.')}
              <label class="field" style="margin-top:var(--s-3)"><span>New comment</span><span class="textarea" style="min-height:64px;color:var(--muted)">Comment at 0:12…</span></label>
            </div>
          </aside>
        </div>
        ${decideBar()}`;

// ── 3. Review Studio · Design (image pins) + Approve modal ──────────────────
const studioDesign = () => `${studioHead('Exam tips carousel · Design', 'Neha Suresh', 'Version 2 · sent 24 Dec, 11:20', 'Waiting 2 days')}
        <div class="ws">
          <section class="viewer" aria-label="Image and carousel viewer">
            <div class="vtabs" role="tablist" aria-label="Versions"><a href="#" role="tab">v1</a><a href="#" role="tab" aria-selected="true">v2 · latest</a><span class="sp"></span><span class="vmeta">Slide 1 of 5 · 1080 × 1080</span></div>
            <div class="vstage"><div class="framesq"><span class="hl">5 exam tips that actually work</span><span class="bd">Short, tested habits from our faculty for the final exams.</span><span class="cta">Swipe for tips</span><span class="blob"></span><span class="pin" style="left:30%;top:16%">1</span></div></div>
            <div class="controls"><button class="icon-btn" aria-label="Previous slide">${ic('back')}</button><span class="t">1 / 5</span><span class="sp" style="flex:1"></span><span class="t">Click the image to pin a comment</span><button class="icon-btn" aria-label="Next slide">${ic('right')}</button></div>
          </section>
          <aside class="card">
            ${sideTabs('comments')}
            <div class="card-body">
              ${cmt(1, 'Fathima Rasheed', 'Slide 1', 'v1 note: the headline wrapped to four lines. Fixed in v2.', true)}
              <p class="meta" style="padding-top:var(--s-2)">1 comment, resolved.</p>
            </div>
          </aside>
        </div>
        ${decideBar()}`;
const approveModal = `<div class="scrim">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="ap-title">
      <header><div><h2 id="ap-title">Approve Design · v2</h2><p>Exam tips carousel · Neha Suresh</p></div><button class="icon-btn" aria-label="Close">${ic('x')}</button></header>
      <div class="mbody">
        <div class="alert-box danger" role="alert">${ic('alert')}<p>Choose a rating from 1 to 5 stars to approve.</p></div>
        <div class="field"><span>Rating <span class="req">*</span></span>
          <span class="stars err" role="radiogroup" aria-label="Rating, required to approve" aria-invalid="true">${[0, 0, 0, 0, 0].map(() => star(false)).join('')}</span>
          <span class="err">${ic('alert')}Rating is required</span></div>
        <div class="field"><span>Quality tags (optional)</span>
          <span class="tagpick">${['Sharp Hook', 'Clean Audio', 'On Brand', 'Punchy Edit', 'Great Pacing', 'Stunning Visuals'].map((t, i) => `<a class="fchip" href="#"${i === 2 || i === 5 ? ' aria-pressed="true"' : ''}>${t}</a>`).join('')}</span></div>
        <label class="field"><span>Feedback for Neha (optional)</span><span class="textarea">Clean layout, and the headline reads well on a phone now.</span></label>
        <label class="auto" style="gap:var(--s-3)"><span class="chk"></span>Also share to Team chat</label>
        <p class="meta">Rating averages appear only after 3 ratings.</p>
      </div>
      <footer><a class="btn btn-secondary" href="#">Cancel</a><a class="btn btn-primary" href="#">${ic('check')}Approve</a></footer>
    </div>
  </div>`;

// ── 4. Review Studio · Script (document) + Request revision modal ───────────
const ML_HOOK = 'മൂന്ന് മാസം മുമ്പ് സ്റ്റേജിൽ സംസാരിക്കാൻ എനിക്ക് പേടിയായിരുന്നു.';
const ML_2 = 'ഇന്ന് ഞാൻ കോളേജ് ഫെസ്റ്റ് ഹോസ്റ്റ് ചെയ്തു.';
const ML_3 = 'ഓരോ ആഴ്ചയും ചെറിയ അവതരണങ്ങൾ, ഓരോ തവണയും കുറച്ചുകൂടി ധൈര്യം.';
const ML_CTA = 'അഡ്മിഷൻ തുടങ്ങി. ലിങ്ക് ബയോയിൽ.';
const ML_TITLE = 'വിദ്യാർത്ഥി അനുഭവം: അശ്വതി';
const scriptPage = (pins = false) => `<div class="a4" style="position:relative">
                <h2 lang="ml">${ML_TITLE}</h2>
                <p class="en">Student testimonial · Reel script · target 45 seconds</p>
                <p class="ml" lang="ml">${ML_HOOK}</p>
                <p class="ml" lang="ml">${ML_2}</p>
                <table aria-label="Scene table">
                  <thead><tr><th style="width:40px">#</th><th>Visual</th><th>Audio (voice-over)</th><th style="width:56px">Time</th></tr></thead>
                  <tbody>
                    <tr><td>1</td><td data-label="Visual">Close-up: Aswathy backstage, hands shaking</td><td data-label="Audio (voice-over)" class="ml" lang="ml">${ML_HOOK}</td><td data-label="Time" class="num">0:00</td></tr>
                    <tr><td>2</td><td data-label="Visual">Wide: Aswathy on stage with the mic, crowd cheering</td><td data-label="Audio (voice-over)" class="ml" lang="ml">${ML_2}</td><td data-label="Time" class="num">0:06</td></tr>
                    <tr><td>3</td><td data-label="Visual">Montage: weekly class presentations</td><td data-label="Audio (voice-over)" class="ml" lang="ml">${ML_3}</td><td data-label="Time" class="num">0:14</td></tr>
                    <tr><td>4</td><td data-label="Visual">End card: admissions banner and link</td><td data-label="Audio (voice-over)" class="ml" lang="ml">${ML_CTA}</td><td data-label="Time" class="num">0:38</td></tr>
                  </tbody>
                </table>
              </div>`;
const studioScript = () => `${studioHead('Student testimonial: Aswathy · Script', 'Anjali Krishnan', 'Version 1 · sent 23 Dec, 15:40', 'Waiting 3 days')}
        <div class="ws">
          <section class="card" aria-label="Document viewer" style="overflow:hidden">
            <div class="desk">${scriptPage(true)}</div>
          </section>
          <aside class="card">
            ${sideTabs('comments')}
            <div class="card-body">
              <p class="meta" style="padding-top:var(--s-3)">No comments yet. Select text to pin a comment to it.</p>
            </div>
          </aside>
        </div>
        ${decideBar()}`;
const ROOT_CAUSES = ['Brief unclear', 'Creative direction unclear', 'Technical error', 'Brand guideline deviation', 'Scope change', 'Approval delay', 'Other'];
const revisionModal = `<div class="scrim">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="rv-title">
      <header><div><h2 id="rv-title">Request revision · Script v1</h2><p>Student testimonial: Aswathy · Anjali Krishnan</p></div><button class="icon-btn" aria-label="Close">${ic('x')}</button></header>
      <div class="mbody">
        <div class="alert-box danger" role="alert">${ic('alert')}<p>Two things are missing: the cause of this change request, and a comment or a written note.</p></div>
        <fieldset class="field" style="border:0;padding:0;margin:0" aria-invalid="true"><span>Root cause <span class="req">*</span></span>
          <span style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s-2)">${ROOT_CAUSES.map((r) => `<label class="auto" style="border:1px solid var(--danger);border-radius:8px;padding:0 var(--s-3);gap:var(--s-2)"><span class="chk" style="border-radius:50%"></span>${r}</label>`).join('')}</span>
          <span class="err">${ic('alert')}Choose the cause of this change request.</span></fieldset>
        <label class="field"><span>What should change <span class="req">*</span></span><span class="textarea" style="border-color:var(--danger);color:var(--muted)">Describe the changes, or pin comments on the document.</span>
          <span class="err">${ic('alert')}Add at least one pinned comment or a written note.</span></label>
        <p class="meta">Pinned comments on the document count as notes.</p>
      </div>
      <footer><a class="btn btn-secondary" href="#">Cancel</a><a class="btn btn-primary" href="#">Send back for revision</a></footer>
    </div>
  </div>`;

// ── 5. Review Studio · Shoot (per clip) ─────────────────────────────────────
const CLIPS_R = [
  ['Shot 1 · Take 2', 'Wide: lab entrance', '0:14', 'approved', 'Approved', 0],
  ['Shot 2 · Take 1', 'Dr. Anitha at the bench, medium', '0:22', 'changes', 'Reshoot needed', 2],
  ['Shot 3 · Take 3', 'Close-up: titration', '0:09', 'approved', 'Approved', 0],
  ['Shot 4 · Take 1', 'Students at the lab tables', '0:18', 'waiting', 'Waiting for review', 0],
  ['Shot 5 · Take 2', 'Interview, two-shot', '0:41', 'waiting', 'Waiting for review', 1],
  ['Shot 6 · Take 1', 'Exit, corridor', '0:07', 'approved', 'Approved', 0],
];
const studioShoot = () => `${studioHead('Faculty spotlight: Dr. Anitha · Shoot', 'Vishnu Prasad', 'Version 1 · 6 clips · sent 24 Dec, 18:05', 'Waiting 2 days')}
        <div class="clips">
          ${CLIPS_R.map(([n, d, dur, tone, st, th]) => `<article class="card clip"><div class="thumb">${ic('play', 'svg-24')}<span class="dur">${dur}</span><span class="st">${chip(tone, st)}</span></div>
            <div class="cb"><b>${n}</b><span style="color:var(--text-2)">${d}</span></div>
            <div class="cf">${tone === 'waiting' ? `<a class="btn btn-secondary" href="#">Reshoot</a><a class="btn btn-secondary" href="#">${ic('check')}Approve clip</a>` : `<a class="btn btn-ghost" href="#">${tone === 'approved' ? 'Change to reshoot' : 'Change to approved'}</a>`}</div>
            <div class="thread-mini">${ic('chat')}${th ? `${th} ${th === 1 ? 'reply' : 'replies'} on this clip` : 'No comments on this clip'}</div></article>`).join('\n          ')}
        </div>
        ${decideBar('<span class="num"><b style="color:var(--ink)">4 of 6</b> clips decided</span>', 'Approve shoot')}`;

// ── Workspace pieces ────────────────────────────────────────────────────────
const wsHead = (title, cal, status, due, working, extra = '') => `        <nav class="crumbs"><a href="#">${ic('back')}My Work</a></nav>
        <div class="ws-head">
          <div><h1>${title}</h1>
            <div class="ws-meta">${chip(status[0], status[1])}<span>${cal}</span><span class="mine">${ic('calendar')}Your due date: ${due}</span><span class="mine">${ic('play')}${working}</span>${extra}</div></div>
        </div>`;
const wsBar = (left, primary, secondary = '') => `<div class="decide" role="region" aria-label="Step actions"><span class="info">${left}</span><span class="sp"></span>${secondary}<a class="btn btn-primary" href="#">${ic('send')}${primary}</a></div>`;
const earlier = (rows) => `<section class="card"><div class="card-head"><h2>Earlier steps</h2><span class="end"><span class="ro-tag">${ic('lock')}Read-only</span></span></div><div class="card-body">${rows.map(([s, who, what]) => `<div class="linkrow"><span class="t"><b>${s} · approved</b><span>${who} · ${what}</span></span><a class="btn btn-ghost" href="#">${ic('external')}Open</a></div>`).join('')}</div></section>`;

// ── 6. Writing workspace ────────────────────────────────────────────────────
const writing = () => `${wsHead('Student testimonial: Aswathy · Script', CAL.sm, ['progress', 'In progress'], 'Mon 28 Dec', 'Working for 1 d 2 h, since you pressed Start')}
        <div class="ws">
          <section class="card" style="overflow:hidden" aria-label="Writing Studio">
            <div class="ribbon full" role="toolbar" aria-label="Formatting">
              <button class="icon-btn" aria-label="Undo">${ic('back')}</button><button class="icon-btn" aria-label="Redo">${ic('right')}</button><span class="div"></span>
              <span class="select">Normal body ${ic('chevron')}</span><span class="select">Manjari ${ic('chevron')}</span><span class="div"></span>
              <button class="icon-btn" aria-label="Bold">B</button><button class="icon-btn" aria-label="Italic"><i>I</i></button><button class="icon-btn" aria-label="Underline"><u>U</u></button><span class="div"></span>
              <button class="icon-btn" aria-label="Bullet list">${ic('list')}</button><button class="icon-btn" aria-label="Insert scene table">${ic('grid')}</button><button class="icon-btn" aria-label="Insert link">${ic('link')}</button><span class="div"></span>
              <button class="icon-btn" aria-label="Find and replace">${ic('search')}</button><span class="select">100% ${ic('chevron')}</span>
              <span style="flex:1"></span><a class="btn btn-ghost" href="#">${ic('history')}Versions</a><a class="btn btn-ghost" href="#">${ic('eye')}Teleprompter</a><a class="btn btn-ghost" href="#">${ic('download')}PDF (A4)</a>
            </div>
            <div class="ribbon m-only" role="toolbar" aria-label="Formatting"><button class="icon-btn" aria-label="Bold">B</button><button class="icon-btn" aria-label="Italic"><i>I</i></button><button class="icon-btn" aria-label="Bullet list">${ic('list')}</button><span style="flex:1"></span><a class="btn btn-ghost" href="#">${ic('eye')}Teleprompter</a></div>
            <div class="desk">${scriptPage()}</div>
            <div class="statusline"><span>Malayalam</span><span class="num">96 words</span><span>Saved 2 min ago</span><span>Online</span></div>
          </section>
          <aside class="card" aria-label="Writing tools">
            <div class="tool"><h3>${ic('file')}Creative brief</h3><span style="color:var(--text-2)">Objective: show growth in confidence. Audience: Plus Two students and parents. Tone: warm, honest.</span></div>
            <div class="tool"><h3>${ic('clock')}Duration estimate</h3><span class="big">0:42 <span class="meta">of 0:45 target</span></span><div class="pbar" aria-hidden="true"><i style="width:93%;background:var(--st-approved-fg)"></i></div><label class="field"><span>Speaking pace</span><span class="select">140 words a minute ${ic('chevron')}</span></label></div>
            <div class="tool"><h3>${ic('flag')}Hook check</h3><span>Opening line detected:</span><span lang="ml" style="font-family:var(--font-ml);font-size:16px;line-height:26px;color:var(--ink)">${ML_HOOK}</span><span class="meta">9 words, read in about 4 seconds.</span></div>
            <div class="tool"><h3>${ic('camera')}Shot list <span class="meta">(4, from the Visual column)</span></h3>
              <div class="shot"><b>1</b>Close-up: Aswathy backstage</div><div class="shot"><b>2</b>Wide: on stage with the mic</div><div class="shot"><b>3</b>Montage: class presentations</div><div class="shot"><b>4</b>End card: admissions banner</div></div>
            <div class="tool"><h3>${ic('chat')}Comments</h3><span class="meta">No comments on this version yet.</span></div>
          </aside>
        </div>
        <p class="meta m-only" style="margin-top:var(--s-4)">On a phone: the A4 page reflows to the screen. Fonts, zoom, inserting a scene table, Find and replace, and PDF export are on desktop.</p>
        ${wsBar('<span>Script is the first step: there are no earlier outputs.</span>', 'Submit for review', '<a class="btn btn-secondary" href="#">Save</a>')}`;

// ── 7. Design workspace ─────────────────────────────────────────────────────
const design = () => `${wsHead('Exam tips carousel · Design', CAL.sm, ['changes', 'Changes requested'], 'Mon 28 Dec', 'Working for 2 d 4 h, since you pressed Start', '<span class="badge viewer">Rework · v3</span>')}
        <div class="ws">
          <div class="col">
            <section class="card" aria-labelledby="h-canvas">
              <div class="card-head"><h2 id="h-canvas">Slides</h2><span class="n num">5</span><span class="end"><span class="sizes" role="group" aria-label="Size guide"><a class="size" href="#" aria-pressed="true"><i style="width:14px;height:14px"></i>Feed square 1080 × 1080</a><a class="size hide-phone" href="#"><i style="width:9px;height:16px"></i>Story / Reel 1080 × 1920</a></span></span></div>
              <div style="display:grid;place-items:center;padding:var(--s-5);background:var(--surface-2)"><div class="framesq" style="outline:1px dashed var(--accent);outline-offset:-24px"><span class="hl">5 exam tips that actually work</span><span class="bd">Short, tested habits from our faculty for the final exams.</span><span class="cta">Swipe for tips</span><span class="blob"></span></div></div>
              <div class="slides" aria-label="Slide order (drag to reorder)">${[1, 2, 3, 4, 5].map((n) => `<div class="slide${n === 1 ? ' cur' : ''}"><span class="im">${n}</span><span>${n === 1 ? 'Cover' : `Tip ${n - 1}`}</span></div>`).join('')}<div class="slide"><span class="im" style="background:var(--surface);border-style:dashed">${ic('plus')}</span><span>Add</span></div></div>
            </section>
            <section class="card"><div class="card-head"><h2>Upload</h2></div><div class="card-body"><div class="empty" style="border:1px dashed var(--border-input);border-radius:var(--r-md);padding:var(--s-6)">${ic('upload')}<b>Drop PNG, JPG or a multi-page PDF here</b><span>or choose files.</span></div></div></section>
          </div>
          <aside>
            <section class="card"><div class="card-head"><h2>Changes requested</h2><span class="end meta">Fathima Rasheed · 25 Dec</span></div><div class="card-body"><p class="prose" style="padding-top:var(--s-2)">Tip 3 has too much text for a phone. Keep each tip to one line and move the detail to the caption.</p><p class="meta" style="margin-top:var(--s-2)">Root cause: Creative direction unclear</p></div></section>
            <section class="card"><div class="card-head"><h2>Approved copy</h2><span class="end"><span class="ro-tag">${ic('lock')}From Content, Nikhil Das</span></span></div>
              <div class="card-body" style="padding-top:var(--s-3)">
                ${[['Headline', '5 exam tips that actually work'], ['Subhead', 'Short, tested habits from our faculty'], ['Body copy', 'Sleep 7 hours. Revise in 25-minute blocks. Teach a friend. Solve last year\'s paper. Plan the exam day the night before.'], ['Call to action', 'Swipe for tips']].map(([l, t]) => `<div class="copyblock"><div><span class="lbl">${l}</span><p>${t}</p></div><button class="btn btn-ghost" aria-label="Copy ${l}">Copy</button></div>`).join('')}
              </div></section>
            ${earlier([['Content', 'Nikhil Das', 'copy above, approved 24 Dec']])}
          </aside>
        </div>
        ${wsBar('<span class="num">5 slides · 1080 × 1080</span>', 'Submit v3 for review')}`;

// ── 8. Shoot workspace ──────────────────────────────────────────────────────
const CLIPS_W = [
  ['Shot 1 · Take 2', 'Wide: lab entrance', '0:14', 'approved', 'Approved', null, 'No comments'],
  ['Shot 2 · Take 1', 'Dr. Anitha at the bench', '0:22', 'changes', 'Reshoot needed', null, 'Rahul Varma: mic noise from 0:06'],
  ['Shot 3 · Take 3', 'Close-up: titration', '0:09', 'progress', 'Uploading', 64, 'No comments'],
  ['Shot 4 · Take 1', 'Students at the lab tables', '0:18', 'waiting', 'Waiting for review', null, 'No comments'],
];
const shoot = () => `${wsHead('Faculty spotlight: Dr. Anitha · Shoot', CAL.sm, ['progress', 'In progress'], 'Wed 30 Dec', 'Working for 3 h 10 min, since you pressed Start')}
        <div class="ws">
          <div class="col">
            <section class="card"><div class="card-head"><h2>Clips</h2><span class="n num">4</span><span class="end"><a class="btn btn-secondary" href="#">${ic('camera')}Record clip</a><a class="btn btn-secondary" href="#">${ic('upload')}Upload clips</a></span></div>
              <div class="card-body" style="padding-top:var(--s-4)"><div class="clips">
                ${CLIPS_W.map(([n, d, dur, tone, st, prog, th]) => `<article class="card clip"><div class="thumb">${ic('play', 'svg-24')}<span class="dur">${dur}</span><span class="st">${chip(tone, st)}</span></div>
                  <div class="cb"><b>${n}</b><span style="color:var(--text-2)">${d}</span><span class="meta">1920 × 1080 · 16:9 · ${dur}</span>${prog ? `<div class="pbar" role="progressbar" aria-valuenow="${prog}" aria-valuemin="0" aria-valuemax="100"><i style="width:${prog}%"></i></div><span class="meta num">${prog}% of 212 MB</span>` : ''}</div>
                  <div class="thread-mini">${ic('chat')}${th}</div>
                  ${tone === 'changes' ? `<div class="cf"><a class="btn btn-secondary" href="#">Replace this clip</a></div>` : ''}</article>`).join('\n                ')}
              </div></div></section>
          </div>
          <aside>
            <section class="card"><div class="card-head"><h2>Shot coverage</h2><span class="n num">2 of 5</span></div><div class="card-body"><ul class="checks">
              ${[['Wide: lab entrance', true], ['Dr. Anitha at the bench', false], ['Close-up: titration', true], ['Students at the lab tables', false], ['Interview, two-shot', false]].map(([t, d], i) => `<li class="${d ? 'done' : ''}"><span class="chk${d ? ' on' : ''}"></span><span class="t"><b class="num">${i + 1}.</b> ${t}</span></li>`).join('')}
            </ul><p class="meta">From the approved script's shot list.</p></div></section>
            ${earlier([['Script', 'Anjali Krishnan', 'Faculty spotlight script, version 1']])}
          </aside>
        </div>
        ${wsBar('<span class="num">4 clips · 1 reshoot needed · 1 uploading</span>', 'Submit for review')}`;

// ── 9. Edit workspace ───────────────────────────────────────────────────────
const edit = () => `${wsHead('Admissions open 2027 reel · Edit', CAL.ads, ['changes', 'Changes requested'], 'Tue 29 Dec', 'Working for 6 h 40 min, since you pressed Start', '<span class="badge viewer">Rework · v3</span>')}
        <div class="ws">
          <div class="col">
            <section class="viewer" aria-label="Your cut, version 2">
              <div class="vtabs"><a href="#" aria-selected="true">v2 · sent back</a><a href="#">v1</a><span class="sp"></span><span class="vmeta">Comments shown on the timeline</span></div>
              <div class="vstage" style="min-height:360px"><div class="frame916" style="width:200px"><span class="cap">Admissions for 2027 are open</span></div></div>
              <div class="controls"><button class="icon-btn" aria-label="Play">${ic('play')}</button><span class="t">0:04 / 0:31</span><div class="scrub"><span class="track"></span><span class="done" style="width:13%"></span><span class="mk" style="left:13%">1</span><span class="mk" style="left:45%">2</span><span class="mk" style="left:87%">3</span></div></div>
            </section>
            <section class="card"><div class="card-head"><h2>Upload revised cut</h2></div><div class="card-body"><div class="empty" style="border:1px dashed var(--border-input);border-radius:var(--r-md);padding:var(--s-5)">${ic('upload')}<b>Drop the v3 render here</b><span>MP4 or MOV. Checked for 9:16 and length when it arrives.</span></div>
              <label class="field" style="margin-top:var(--s-3)"><span>Notes for the reviewer</span><span class="textarea" style="min-height:64px;color:var(--muted)">e.g. Trimmed the logo flash, lifted classroom exposure.</span></label></div></section>
            <section class="card"><div class="card-head"><h2>Footage</h2><span class="n num">6 clips from Shoot</span><span class="end"><span class="ro-tag">${ic('lock')}Read-only</span></span></div><div class="card-body">
              ${[['Shot 1 · Take 2', 'Wide: main gate', '0:14'], ['Shot 2 · Take 1', 'Classroom, physics', '0:22'], ['Shot 3 · Take 3', 'Library walk', '0:09']].map(([n, d, t]) => `<div class="linkrow"><span class="t"><b>${n}</b><span>${d} · ${t} · approved by Rahul Varma</span></span><a class="btn btn-ghost" href="#">${ic('download')}Download</a></div>`).join('')}
              <a class="btn btn-ghost" href="#">Show all 6 clips</a></div></section>
          </div>
          <aside>
            <section class="card"><div class="card-head"><h2>Checks on v2</h2></div><div class="card-body">
              <div class="auto"><span class="ok">${ic('done')}</span>Vertical 9:16 (1080 × 1920)</div>
              <div class="auto"><span class="ok">${ic('done')}</span>0:31, under the 90-second limit</div>
            </div></section>
            <section class="card"><div class="card-head"><h2>Revision checklist</h2><span class="n num">1 of 3 done</span></div><div class="card-body"><ul class="checks">
              <li class="done"><span class="chk on"></span><span class="t"><span class="tc" style="color:var(--accent);font-weight:600">0:04</span> The logo flashes for one frame before the cut.</span></li>
              <li><span class="chk"></span><span class="t"><span class="tc" style="color:var(--accent);font-weight:600">0:14</span> Classroom shot is a little dark.<br><a class="btn btn-ghost" style="height:32px;padding:0 8px;margin-left:-8px" href="#">Mark addressed</a></span></li>
              <li><span class="chk"></span><span class="t"><span class="tc" style="color:var(--accent);font-weight:600">0:27</span> Hold the end card one more second.<br><a class="btn btn-ghost" style="height:32px;padding:0 8px;margin-left:-8px" href="#">Mark addressed</a></span></li>
            </ul><p class="meta">From Rahul Varma's review of v2, 26 Dec.</p></div></section>
            ${earlier([['Script', 'Anjali Krishnan', 'version 1, Google Docs'], ['Shoot', 'Vishnu Prasad', '6 clips, listed under Footage']])}
          </aside>
        </div>
        ${wsBar('<span class="num">2 of 3 review notes still open</span>', 'Submit v3 for review')}`;

// ── 10. Post workspace ──────────────────────────────────────────────────────
const post = () => `${wsHead('Open house invite · Post', CAL.am, ['progress', 'In progress'], 'today, Sat 26 Dec', 'Working for 25 min, since you pressed Start')}
        <div class="ws">
          <div class="col">
            <section class="card"><div class="card-head"><h2>Approved deliverable</h2><span class="end"><span class="ro-tag">${ic('lock')}Design · Neha Suresh</span></span></div>
              <div style="display:flex;gap:var(--s-5);padding:var(--s-4) var(--s-5);align-items:center;flex-wrap:wrap"><div class="framesq" style="width:180px"><span class="hl" style="font-size:16px;line-height:20px;left:14px;top:16px;right:14px">Open house: Sat 9 Jan</span><span class="blob" style="width:100px;height:100px;right:-20px;bottom:-20px"></span></div>
                <div style="display:flex;flex-direction:column;gap:var(--s-2)"><b style="color:var(--ink)">open-house-invite_v2.png</b><span class="meta">1080 × 1080 · 1.4 MB · approved 24 Dec</span><a class="btn btn-secondary" href="#">${ic('download')}Download</a></div></div></section>
            <section class="card"><div class="card-head"><h2>Before you post</h2><span class="n num">2 of 4</span></div><div class="card-body"><ul class="checks">
              ${[['Checked aspect ratio and audio on a phone preview', true], ['Set a strong cover frame', true], ['Tagged the student, partner or speaker handles', false], ['Added the link sticker or bio link', false]].map(([t, d]) => `<li class="${d ? 'done' : ''}"><span class="chk${d ? ' on' : ''}"></span><span class="t">${t}</span></li>`).join('')}
            </ul></div></section>
          </div>
          <aside>
            <section class="card"><div class="card-head"><h2>Mark as posted</h2></div><div class="card-body" style="display:flex;flex-direction:column;gap:var(--s-4);padding-top:var(--s-4)">
              <label class="field"><span>Live post link <span class="req">*</span></span><span class="input">https://instagram.com/p/…</span><span class="help">The public link of the post. Required to mark it posted.</span></label>
              <label class="field"><span>Posting notes (optional)</span><span class="textarea" style="min-height:64px;color:var(--muted)">e.g. Posted as a carousel and shared to the story.</span></label>
            </div></section>
            <section class="card"><div class="card-head"><h2>Post asset (optional)</h2></div><div class="card-body"><div class="empty" style="padding:var(--s-4)">${ic('upload')}<span>Upload the final file if it differs from the approved one.</span></div></div></section>
          </aside>
        </div>
        ${wsBar('<span>Publish date is today. No timer: post when the checklist is done.</span>', 'Mark as posted')}`;

export const BATCH2 = [
  { file: 'creative_lead-review-hub', role: 'creative_lead', active: 'review', title: 'Review Hub', bell: 6, counts: { review: 13 }, body: reviewHub, old: 'creative_lead_feedback',
    note: 'Approver view (Creative Manager, Marketing Growth Manager, Admin). Tabs and order from apps/api/src/modules/reviewHub/v2.service.js:53-68 and order.js (urgent or overdue first, then longest waiting, then due soonest). Quiet row actions; one primary: Open Review Studio (a secondary button today). VERIFY: no step-type filter exists in code (filters are calendar and search, v2.service.js:114-117), so none is drawn. Paging changes from 20 per page to the 25 + Load more pattern.' },
  { file: 'creative_lead-review-studio-video', role: 'creative_lead', active: 'review', title: 'Review Studio', bell: 6, counts: { review: 13 }, body: studioVideo, old: 'admin_feedback_review-studio_workItemId_id', back: 'Review Hub', phoneChrome: false, rail: true,
    note: 'Edit step: video player with timecode comment pins (VideoPlayerViewer.tsx), version tabs (versions list today in ReviewStudioSidebar.tsx:195), side tabs Comments / Brief / Earlier outputs / Versions, queue position with previous and next, sticky decision bar with the existing shortcuts. Phone: viewer, then tabs, decision bar fixed at the bottom.' },
  { file: 'creative_lead-review-studio-approve', role: 'creative_lead', active: 'review', title: 'Review Studio', bell: 6, counts: { review: 13 }, body: studioDesign, overlay: approveModal, old: null, back: 'Review Hub', phoneChrome: false, rail: true,
    note: 'Design step with image point pins (ImageViewer.tsx: x/y percent). Approve modal in its error state: rating 1-5 is required (DecisionBar.tsx:109-110); quality tags optional (DecisionBar.tsx:6-13); optional feedback; "Also share to Team chat". The 3-ratings rule for averages is stated, not changed.' },
  { file: 'creative_lead-review-studio-revision', role: 'creative_lead', active: 'review', title: 'Review Studio', bell: 6, counts: { review: 13 }, body: studioScript, overlay: revisionModal, old: null, back: 'Review Hub', phoneChrome: false, rail: true,
    note: 'Script step (document viewer, Malayalam in Manjari). Request revision modal in its error state: one of the 7 canonical root causes (packages/shared/src/index.ts:652-660, "Choose the cause of this change request.") and at least one pinned comment or a written note (DecisionBar.tsx:124-128).' },
  { file: 'creative_lead-review-studio-shoot', role: 'creative_lead', active: 'review', title: 'Review Studio', bell: 6, counts: { review: 13 }, body: studioShoot, old: null, back: 'Review Hub', phoneChrome: false, rail: true,
    note: 'Shoot review per clip: Approve clip / Reshoot (ShootReviewView.tsx, ClipCard.tsx), clip thread count, then Approve shoot. VERIFY: whether Approve shoot is blocked until every clip is decided; the bar only shows the count.' },
  { file: 'executive-ws-writing', role: 'executive', person: 'writer', active: 'mywork', title: 'Writing Studio', bell: 5, counts: { review: 1 }, body: writing, old: 'writer1_work_id_writing-studio', back: 'My Work', phoneChrome: false, rail: true,
    note: 'Writer (Executive). A4 canvas with Manjari Malayalam, scene table with a Visual column that feeds the automatic shot list (WritingStudioSidebar.tsx:169-172, 484-490), duration estimate vs reel target, hook check, comments. Own due date and own time since Start only. VERIFY: caption and hashtag counters are not in the Writing Studio code (captions are written on the Post step, MediaWorkspacePage.tsx:242), so they are not drawn; scene-table header names are not fixed in code (insertTable 4×4, WritingStudioRibbon.tsx:117-122). Desktop-only: fonts, zoom, inserting a scene table, Find and replace, PDF export. The old capture shows the workspace locked in the demo.' },
  { file: 'executive-ws-design', role: 'executive', person: 'designer', active: 'mywork', title: 'Design workspace', bell: 5, counts: { review: 1 }, body: design, old: 'designer1_work_id_design', back: 'My Work', phoneChrome: false, rail: true,
    note: 'Graphic Designer (Executive) on rework. Approved copy panel with copy buttons (Headline, Subhead, Body copy, Call to action), size guides (Feed square 1080×1080, Story/Reel 1080×1920, multi-page PDF), slide order strip, upload; the review note and root cause. Phone: slides reorder with move buttons instead of drag (VERIFY: drag order exists, move buttons are a phone proposal).' },
  { file: 'executive-ws-shoot', role: 'executive', person: 'camera', active: 'mywork', title: 'Shoot workspace', bell: 5, counts: { review: 1 }, body: shoot, old: 'video1_work_id_shoot', back: 'My Work', phoneChrome: false, rail: true,
    note: 'Cinematographer (Executive). Record clip and upload, upload progress (UploadManager.tsx), per-clip metadata, status and thread (ClipCard.tsx, MediaThread.tsx), Replace this clip on a reshoot, shot coverage checklist from the approved script. Phone is the main shoot device: the same page, one column, Record clip first.' },
  { file: 'executive-ws-edit', role: 'executive', person: 'editor', active: 'mywork', title: 'Edit workspace', bell: 5, counts: { review: 1 }, body: edit, old: 'editor1_work_id_edit', back: 'My Work', phoneChrome: false, rail: true,
    note: 'Video Editor (Executive) on rework. Own cut with timecode notes, automatic 9:16 and 90-second checks (EditWorkspace.tsx), revision checklist with Mark addressed, footage from Shoot (read-only, download), upload revised cut with notes. Desktop-only: none; on a phone the footage list starts collapsed.' },
  { file: 'sm_manager-ws-post', role: 'sm_manager', active: 'mywork', title: 'Post workspace', bell: 4, counts: { review: 2 }, body: post, old: 'sm_manager_work_id_post', back: 'My Work', phoneChrome: false, rail: true,
    note: 'Post step (SM Manager). Approved deliverable with Download, the 4-item pre-posting checklist and posting notes (PostWorkspace.tsx), optional post asset upload, live link required to Mark as posted (PostWorkspace.tsx:51, 378-433). No publish-date timer. VERIFY: "copy caption / hashtags" is not in the Post workspace code, so it is not drawn.' },
];
