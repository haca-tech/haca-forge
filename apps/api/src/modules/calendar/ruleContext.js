import { todayKey } from '@mmp/shared';
import { Person } from '../people/model.js';
import { ownerCandidates } from '../workload/service.js';
import { ownerCandidateRoles, stepTakingRoles } from '../../lib/roleAccess.js';
import { ownableStepsFor } from '../workItems/ownerRule.js';

const STEP_FIELDS = ['status', 'isLocked', 'isSkipped', 'dueDate', 'deadline', 'latestVersionStatus', 'revisions'];
const idOf = (v) => (v && typeof v === 'object' ? String(v._id ?? '') : v ? String(v) : '');

/**
 * What the shared plan-row rules read from the database, once per request
 * (@mmp/shared validatePlanRows / suggestOwners / ownerProblemFor):
 *   people     every active person an owner value may name (and any inactive one it does name);
 *   ownable    per calendar, the steps each person may own there (job role; Post for posters);
 *   candidates the people suggestions choose from, with their open steps (workload).
 * The grid sends the same context to the browser, so its live checks match the API.
 */
export async function buildRuleContext({ calendars = ['sm'], referencedIds = [], now = new Date() } = {}) {
  const members = await Person.find({ role: { $in: ownerCandidateRoles() }, status: 'active' })
    .select('name preferredName role jobRole status workPreferences activeStepLimit calendarScope')
    .lean();
  const people = {};
  for (const m of members) people[String(m._id)] = { name: m.name, status: m.status, jobRole: m.jobRole || '', role: m.role, workPreferences: m.workPreferences || [] };
  const missing = [...new Set(referencedIds.map(idOf).filter((id) => id && !people[id] && /^[0-9a-f]{24}$/i.test(id)))];
  if (missing.length) {
    for (const p of await Person.find({ _id: { $in: missing } }).select('name status jobRole role').lean()) {
      people[String(p._id)] = { name: p.name, status: p.status, jobRole: p.jobRole || '', role: p.role, workPreferences: [] };
    }
  }
  const ownable = {};
  for (const cal of [...new Set(calendars.filter(Boolean))]) ownable[cal] = Object.fromEntries(await ownableStepsFor(members, cal));
  const takers = new Set(stepTakingRoles());
  const candidates = (await ownerCandidates(members.filter((m) => takers.has(m.role)))).map((c) => ({
    id: c.id,
    name: c.name,
    activeStepLimit: c.activeStepLimit ?? null,
    role: c.person.role,
    workPreferences: c.person.workPreferences || [],
    steps: (c.steps || []).map((s) => Object.fromEntries(STEP_FIELDS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]))),
  }));
  return { today: todayKey(now), people, ownable, candidates };
}

/** Owner ids a set of rows names (stage owners and posting owners). */
export function referencedOwnerIds(rows = []) {
  const ids = [];
  for (const r of rows) {
    if (r?.postingOwnerId) ids.push(r.postingOwnerId);
    for (const st of r?.stagePlan || []) if (st?.ownerId) ids.push(st.ownerId);
  }
  return ids;
}
