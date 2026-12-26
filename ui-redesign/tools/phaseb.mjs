// Phase B builder: writes each batch's pages (Flat SaaS) to mockups/desktop and mockups/mobile,
// and the page list used by review.mjs. Usage: node ui-redesign/tools/phaseb.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MENUS, page } from './lib.mjs';
import { BATCH1, PEOPLE } from './batch1.mjs';
import { BATCH2, PEOPLE2 } from './batch2.mjs';
import { BATCH3 } from './batch3.mjs';
import { BATCH4 } from './batch4.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BATCHES = [['Batch 1 · Calendar, plans and work', BATCH1], ['Batch 2 · Review and workspaces', BATCH2], ['Batch 3 · Team, profiles and settings', BATCH3], ['Batch 4 · Chat, notifications, reports, admin, sign-in and states', BATCH4]];
const list = [];
for (const [batch, pages] of BATCHES) {
  for (const p of pages) {
    const html = p.raw ? p.raw() : page({ dir: 'flat', title: p.title, body: p.body(), note: p.note, menu: MENUS[p.role], active: p.active, person: p.person ? PEOPLE2[p.person] : PEOPLE[p.role], counts: p.counts, bell: p.bell, overlay: p.overlay || '', routeNote: p.routeNote || '', back: p.back || '', phoneChrome: p.phoneChrome !== false, rail: Boolean(p.rail) });
    for (const vp of ['desktop', 'mobile']) fs.writeFileSync(path.join(ROOT, 'mockups', vp, `${p.file}.html`), html);
    list.push({ batch, file: p.file, role: p.role, title: p.title, note: p.note, routeNote: p.routeNote || '', old: p.old || null });
  }
}
fs.writeFileSync(path.join(ROOT, 'tools', 'pages.json'), JSON.stringify(list, null, 2));
console.log(list.length, 'pages');
