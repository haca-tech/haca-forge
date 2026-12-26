// Builds ui-redesign/review.html: each new mockup beside the matching old audit screenshot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const screens = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'screens.json'), 'utf8'));
const OLD = {
  'creative_lead-dashboard': ['creative_lead_dashboard', 'Old: Creative Manager (Rahul Varma)'],
  'sm_manager-dashboard': ['sm_manager_dashboard', 'Old: SM Manager (Sara Menon)'],
  'admin-dashboard': ['admin_dashboard', 'Old: Admin (Arun Nair)'],
  'creative_head-dashboard': ['viewer_dashboard', 'Old: Viewer (Joseph Mathew). The audit has no Marketing Head capture; it is the same page.'],
  'executive-my-work': ['writer1_my-work', 'Old: Executive, Writer (Anjali Krishnan)'],
};
const fig = (src, label, kind, href) => `<figure class="${kind}"><figcaption><span class="tag ${kind}">${label}</span>${href ? ` <a href="${href}">Open HTML</a>` : ''}</figcaption><div class="frame"><img src="${src}" alt="${label}" loading="lazy"></div></figure>`;
const sections = screens.map((s) => {
  const [old, oldLabel] = OLD[s.file];
  return `<section id="${s.file}">
  <h2>${s.title} · <code>${s.file}</code></h2>
  <p class="seen">${s.note}</p>
  <h3>Desktop 1440 × 900</h3>
  <div class="row3">
    ${fig(`old/${old}_1440.png`, oldLabel, 'old')}
    ${fig(`mockups/desktop/${s.file}--glass.png`, 'New: Direction 1 · Refined glass', 'new', `mockups/desktop/${s.file}--glass.html`)}
    ${fig(`mockups/desktop/${s.file}--flat.png`, 'New: Direction 2 · Flat SaaS', 'new', `mockups/desktop/${s.file}--flat.html`)}
  </div>
  <h3>Phone 390 × 844 (full page; the first 844 px is the viewport)</h3>
  <div class="row3 phone">
    ${fig(`old/${old}_390.png`, oldLabel, 'old')}
    ${fig(`mockups/mobile/${s.file}--glass-full.png`, 'New: Direction 1 · Refined glass', 'new', `mockups/mobile/${s.file}--glass.html`)}
    ${fig(`mockups/mobile/${s.file}--flat-full.png`, 'New: Direction 2 · Flat SaaS', 'new', `mockups/mobile/${s.file}--flat.html`)}
  </div>
</section>`;
}).join('\n');
const pagesFile = path.join(ROOT, 'tools', 'pages.json');
const pages = fs.existsSync(pagesFile) ? JSON.parse(fs.readFileSync(pagesFile, 'utf8')) : [];
const batches = [...new Set(pages.map((p) => p.batch))];
const phaseB = batches.map((b) => `<section class="batch"><h2 class="bh">Phase B · ${b}</h2><p class="seen">Flat SaaS. Desktop 1440 × 900 viewport; phone 390 × 844, full page.</p></section>
${pages.filter((p) => p.batch === b).map((p) => `<section id="${p.file}">
  <h2>${p.title} · <code>${p.file}</code></h2>
  <p class="seen">${p.note}</p>${p.routeNote ? `<p class="seen route"><b>Routes:</b> ${p.routeNote}</p>` : ''}
  <div class="row3 b">
    ${p.old ? fig(`old/${p.old}_1440.png`, 'Old (audit capture)', 'old') : '<figure class="old none"><figcaption><span class="tag old">Old</span></figcaption><p class="seen" style="padding:12px">No capture of this screen in the audit.</p></figure>'}
    ${fig(`mockups/desktop/${p.file}.png`, 'New · desktop', 'new', `mockups/desktop/${p.file}.html`)}
    ${fig(`mockups/mobile/${p.file}-full.png`, 'New · phone', 'new', `mockups/mobile/${p.file}.html`)}
  </div>
</section>`).join('\n')}`).join('\n');
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Team-Space redesign · review gallery</title>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="design-system/tokens.css">
<style>
  body { margin: 0; font-family: var(--font); color: var(--text); background: var(--canvas); font-size: 14px; line-height: 20px; }
  header { padding: 32px; background: #fff; border-bottom: 1px solid var(--border); }
  header img { height: 20px; }
  h1 { font-size: 32px; line-height: 40px; margin: 16px 0 4px; color: var(--ink); }
  header p { margin: 4px 0; color: var(--text-2); max-width: 90ch; }
  nav.toc { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
  nav.toc a { height: 32px; display: inline-flex; align-items: center; padding: 0 12px; border: 1px solid var(--border-input); border-radius: 8px; color: var(--ink); text-decoration: none; background: #fff; }
  section { padding: 32px; border-bottom: 1px solid var(--border); }
  h2 { font-size: 24px; line-height: 32px; margin: 0; color: var(--ink); }
  h2 code { font-size: 14px; color: var(--muted); font-weight: 500; }
  h3 { font-size: 16px; margin: 24px 0 12px; color: var(--text-2); font-weight: 600; }
  .seen { color: var(--text-2); max-width: 110ch; margin: 8px 0 0; }
  .row3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .row3.phone { grid-template-columns: repeat(3, minmax(0, 390px)); }
  figure { margin: 0; background: #fff; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
  figure.old { opacity: .97; }
  figcaption { padding: 8px 12px; border-bottom: 1px solid var(--border); display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 12px; line-height: 16px; }
  figcaption a { color: var(--accent); margin-left: auto; }
  .tag { display: inline-flex; align-items: center; height: 24px; padding: 0 8px; border-radius: 6px; font-weight: 600; }
  .tag.old { background: var(--st-changes-bg); color: var(--st-changes-fg); }
  .tag.new { background: var(--st-approved-bg); color: var(--st-approved-fg); }
  .frame { max-height: 900px; overflow: auto; }
  .phone .frame { max-height: 1200px; }
  .frame img { display: block; width: 100%; height: auto; }
  .row3.b { grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) minmax(0, 390px); }
  .bh { font-size: 32px; line-height: 40px; }
  .batch { background: #fff; }
  .route { background: #fffbe6; border: 1px dashed #b49a2c; border-radius: 8px; padding: 8px 12px; }
  .route code { font-size: 12px; }
</style>
</head>
<body>
<header>
  <img src="../apps/web/public/brand/haca-teamspace-lockup.png" alt="HACA Team-Space">
  <h1>Redesign review</h1>
  <p><b>Phase A</b> (approved: Flat SaaS) is first; <b>Phase B</b> batches follow below.</p>
  <p>Each screen is shown three times: <b>Old</b> (the UI/UX audit capture of the current app) and the two <b>New</b> directions. Old desktop captures are full-page; new desktop captures are the 1440 × 900 viewport.</p>
  <p>Design system: <a href="design-system/roles.md">roles</a> · <a href="design-system/color-palette.md">colour</a> · <a href="design-system/typography.md">type</a> · <a href="design-system/component-guidelines.md">components</a> · <a href="design-system/tokens.css">tokens.css</a></p>
  <nav class="toc">${screens.map((s) => `<a href="#${s.file}">A · ${s.file}</a>`).join('')}${pages.map((p) => `<a href="#${p.file}">B · ${p.file}</a>`).join('')}</nav>
</header>
${sections}
${phaseB}
</body>
</html>
`;
fs.writeFileSync(path.join(ROOT, 'review.html'), html);
console.log('review.html', screens.length, 'screens');
