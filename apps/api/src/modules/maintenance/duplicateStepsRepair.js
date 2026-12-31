/**
 * TEMPORARY (duplicate workflow steps repair, see docs/PROGRESS.md). Remove after the repair and the
 * unique step index, with the admin maintenance routes, the Settings panel and the script.
 *
 * Removes the duplicate workflow steps of the plan rows named (never all rows found), at most
 * MAX_ROWS per call. Shared by the admin routes (Preview / Repair / Undo) and
 * scripts/repair-duplicate-steps.js. Raw collections only (no app models, no index or schema work).
 *
 * For each stage a row has more than once ONE step is kept:
 *   - the copy with real work (started, submitted, approved, files, comments, ratings, help, pause,
 *     blocker); the untouched copies are removed;
 *   - if no copy has work, the earlier one (created first; then the smaller id);
 *   - if more than one copy has work, NOTHING in that row is changed; the row is listed.
 * Kept steps keep their ids, owners, dates and start times. On the kept steps: the order is 1..n;
 * a step whose earlier steps are all approved is unlocked (an approval that unlocked the copy being
 * removed is carried over to the kept one, with its unlock time); an untouched step that should still
 * wait is locked. Notices for a removed copy are pointed at the kept one, or removed when the same
 * person already has the same notice for the kept step (no duplicates; no new notices are sent).
 * Pause links (pausedBy, urgentStepId) are pointed at the kept step; editor locks of a removed copy
 * are removed. Progress and workload are counted from the steps when read.
 *
 * Safety: Preview only reads. Repair needs the fingerprint Preview gave for each row and skips a row
 * whose steps changed since. Before the first write every affected row, all its steps and every
 * record linked to them are saved (backup store), and every change is added to it as it is made.
 * Each row is claimed with the app's claim (contentpieces.stageRepairClaimedAt); each step is re-read
 * just before it is removed. A second run changes nothing. Undo (restore) puts back what was removed
 * and reverts what was changed, unless it changed again since.
 */
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { STEP_STAGE_INDEX_NAME } from '../workItems/stepStageIndex.js';

const { ObjectId } = mongoose.Types;

export const MAX_ROWS = 25;
/** The app's claim expiry (stageClaimSettings.ttlMs in calendar/plan.service.js). */
export const CLAIM_TTL_MS = 5 * 60 * 1000;
/** Test hook (no-op normally): runs after the row is claimed and before it is re-read and changed. */
export const repairHooks = { beforeRow: null };
export const BACKUP_KIND = 'repair-duplicate-steps-backup';
export const BACKUP_COLLECTION = 'maintenancebackups';

const DONE = ['Approved', 'Published'];

// Records linked to a step. `work`: its presence means someone worked on the step.
export const LINKS = [
  { coll: 'submissions', field: 'workItemId', work: true, label: 'submissions' },
  { coll: 'submissioncomments', field: 'workItemId', work: true, label: 'comments' },
  { coll: 'ratings', field: 'workItemId', work: true, label: 'ratings' },
  { coll: 'feedbackentries', field: 'workItemId', work: true, label: 'feedback' },
  { coll: 'revisionflags', field: 'workItemId', work: true, label: 'revision flags' },
  { coll: 'mediaitems', field: 'stageItemId', work: true, label: 'files' },
  { coll: 'helprequests', field: 'workItemId', work: true, label: 'help requests' },
  { coll: 'pauserequests', field: 'workItemId', work: true, label: 'pause requests' },
  { coll: 'blockers', field: 'workItemId', work: true, label: 'blockers' },
  { coll: 'pauserequests', field: 'urgentStepId', work: false },
  { coll: 'editorlocks', field: 'workItemId', work: false },
  { coll: 'assignment_overrides', field: 'workItemId', work: false },
];

const idIn = (ids) => ({ $in: ids.flatMap((id) => [new ObjectId(String(id)), String(id)]) });
const linkRegex = (id) => ({ $regex: `id=${id}(?![0-9a-f])` });
const fmt = (d) => (d ? new Date(d).toISOString().replace('T', ' ').slice(0, 19) + 'Z' : '-');
const istDay = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 36e5).toISOString().slice(0, 10) : '-');

export function isRowId(id) {
  return typeof id === 'string' && ObjectId.isValid(id) && String(new ObjectId(id)) === id;
}

/** Row ids checked: unique, valid, 1..MAX_ROWS. Throws a message for the caller. */
export function checkRowIds(rowIds) {
  if (!Array.isArray(rowIds) || !rowIds.length) throw new Error('Name the rows to repair.');
  const ids = [...new Set(rowIds.map(String))];
  const bad = ids.filter((id) => !isRowId(id));
  if (bad.length) throw new Error(`Not a row id: ${bad.slice(0, 3).join(', ')}`);
  if (ids.length > MAX_ROWS) throw new Error(`At most ${MAX_ROWS} rows at a time (${ids.length} given).`);
  return ids;
}

// ---------------------------------------------------------------- reading a row
function stepHasOwnWork(s) {
  return Boolean(
    s.status !== 'Not Started' || s.startedAt || s.submittedAt || s.approvedAt || s.postedAt || s.decisionAt || s.resubmittedAt ||
      (s.rounds || []).length || (s.intervals || []).length || s.pauseState
  );
}

/** Per step: what work is linked to it ({ submissions: 1, ... }). */
async function linkedWork(db, ids) {
  const out = new Map(ids.map((id) => [String(id), {}]));
  if (!ids.length) return out;
  for (const l of LINKS.filter((x) => x.work)) {
    const rows = await db.collection(l.coll).aggregate([{ $match: { [l.field]: idIn(ids) } }, { $group: { _id: `$${l.field}`, n: { $sum: 1 } } }]).toArray();
    for (const r of rows) {
      const e = out.get(String(r._id));
      if (e) e[l.label] = (e[l.label] || 0) + r.n;
    }
  }
  return out;
}

/** What a step looked like (for "changed since Preview"). */
const fingerprintOf = (s, work) =>
  JSON.stringify([String(s._id), s.status, s.startedAt, s.submittedAt, s.approvedAt, s.postedAt, s.isLocked, s.isSkipped, String(s.ownerId || ''), s.stageOrder, s.stageKey, (s.rounds || []).length, s.pauseState || null, s.updatedAt, work]);

/** The row, its steps (each with its raw document, linked work and fingerprint) and owner names. */
export async function readRow(db, rowId) {
  const row = await db.collection('contentpieces').findOne({ _id: new ObjectId(rowId) });
  if (!row) return { row: null, steps: [] };
  const docs = await db.collection('workitems').find({ contentPieceId: row._id }).sort({ stageOrder: 1, createdAt: 1, _id: 1 }).toArray();
  const work = await linkedWork(db, docs.map((s) => s._id));
  const ownerIds = [...new Set(docs.map((s) => s.ownerId).filter(Boolean).map(String))];
  const people = ownerIds.length ? await db.collection('users').find({ _id: { $in: ownerIds.map((id) => new ObjectId(id)) } }, { projection: { name: 1 } }).toArray() : [];
  const names = new Map(people.map((p) => [String(p._id), p.name]));
  const steps = docs.map((raw) => {
    const w = work.get(String(raw._id)) || {};
    return { raw, _id: raw._id, stageKey: raw.stageKey, stageOrder: raw.stageOrder, status: raw.status, isLocked: Boolean(raw.isLocked), isSkipped: Boolean(raw.isSkipped), createdAt: raw.createdAt, unlockedAt: raw.unlockedAt || null, startedAt: raw.startedAt || null, updatedAt: raw.updatedAt, ownerId: raw.ownerId || null, owner: raw.ownerId ? names.get(String(raw.ownerId)) || null : null, work: w, hasWork: stepHasOwnWork(raw) || Object.keys(w).length > 0, fp: fingerprintOf(raw, w) };
  });
  return { row, steps };
}

const rowFingerprint = (steps) => crypto.createHash('sha256').update(steps.map((s) => s.fp).join('\n')).digest('hex').slice(0, 32);
const earlier = (a, b) => (new Date(a.createdAt || 0) - new Date(b.createdAt || 0)) || String(a._id).localeCompare(String(b._id));
export const describeWork = (s) =>
  [s.status !== 'Not Started' ? s.status : null, s.startedAt ? `started ${fmt(s.startedAt)}` : null, ...Object.entries(s.work).map(([k, n]) => `${n} ${k}`)].filter(Boolean).join(', ') || 'untouched';

/** The decision for one row: nothing to do, a conflict, or which steps go and what changes on the kept ones. */
export function planFor(rowId, { row, steps }) {
  if (!row) return { rowId, outcome: 'row_not_found', steps: [] };
  const base = { rowId, row, topic: row.topic, steps, fingerprint: rowFingerprint(steps) };
  const byStage = new Map();
  for (const s of steps) byStage.set(s.stageKey, [...(byStage.get(s.stageKey) || []), s]);
  const repeated = [...byStage.entries()].filter(([, l]) => l.length > 1);
  if (!repeated.length) return { ...base, outcome: 'nothing_to_repair', keep: [], remove: [], updates: [], kept: steps };
  const conflicts = repeated
    .filter(([, l]) => l.filter((s) => s.hasWork).length > 1)
    .map(([stage, l]) => ({ stage, copies: l.map((s) => ({ stepId: String(s._id), status: s.status, owner: s.owner, work: describeWork(s) })) }));
  if (conflicts.length) return { ...base, outcome: 'more_than_one_copy_has_work', conflicts, keep: [], remove: [], updates: [], kept: steps };

  const keep = [];
  const remove = [];
  for (const [, list] of repeated) {
    const worked = list.filter((s) => s.hasWork);
    const k = worked[0] || [...list].sort(earlier)[0];
    keep.push(k);
    for (const s of list) if (s !== k) remove.push({ step: s, keep: k, reason: worked.length ? 'untouched copy; the other copy has work' : 'untouched copy; both untouched, the earlier one is kept' });
  }
  const removedIds = new Set(remove.map((r) => String(r.step._id)));
  const kept = steps.filter((s) => !removedIds.has(String(s._id))).sort((a, b) => (a.stageOrder - b.stageOrder) || earlier(a, b));

  // On the kept steps: order 1..n, and the locks the approvals so far call for.
  const updates = [];
  let earlierDone = true;
  kept.forEach((s, i) => {
    const set = {};
    if (s.stageOrder !== i + 1) set.stageOrder = i + 1;
    if (!s.isSkipped) {
      if (earlierDone && s.isLocked) {
        const copy = remove.find((r) => r.keep === s && !r.step.isLocked && r.step.unlockedAt);
        set.isLocked = false;
        set.unlockedAt = s.unlockedAt || copy?.step.unlockedAt || new Date();
      } else if (!earlierDone && !s.isLocked && !s.hasWork) {
        set.isLocked = true;
        set.unlockedAt = null;
      }
      if (!DONE.includes(s.status)) earlierDone = false;
    }
    if (Object.keys(set).length) updates.push({ step: s, set });
  });
  return { ...base, outcome: 'repair', keep, remove, updates, kept };
}

const progressOf = (p) => {
  const live = p.kept.filter((s) => !s.isSkipped);
  return { done: live.filter((s) => DONE.includes(s.status)).length, total: live.length };
};
const stepView = (s) => ({ stepId: String(s._id), stage: s.stageKey, stageOrder: s.stageOrder, status: s.status, isLocked: s.isLocked, owner: s.owner, createdAt: s.createdAt, startedAt: s.startedAt, work: describeWork(s) });
const afterState = (p, s) => {
  const u = p.updates?.find((x) => x.step === s);
  const locked = u && 'isLocked' in u.set ? u.set.isLocked : s.isLocked;
  return { stepId: String(s._id), stage: s.stageKey, stageOrder: u?.set.stageOrder ?? s.stageOrder, status: s.status, isLocked: locked, owner: s.owner, startedAt: s.startedAt };
};

/** Compare a plan with the expected result (the file made from the report) for its row. */
function compareWithReport(p, expected) {
  if (!expected) return { compared: false, matches: null, differences: [] };
  const item = (expected.items || []).find((i) => String(i.rowId) === p.rowId);
  if (!item) return { compared: true, matches: false, differences: ['This row is not in the report file.'] };
  const diffs = [];
  if (p.outcome !== 'repair') diffs.push(p.outcome === 'more_than_one_copy_has_work' ? 'More than one copy now has work: nothing will change in this row.' : p.outcome === 'row_not_found' ? 'The row no longer exists.' : 'The row has no repeated step now.');
  const ids = (l) => new Set((l || []).map((x) => String(x.stepId)));
  const keepNow = new Set((p.keep || []).map((s) => String(s._id)));
  const removeNow = new Set((p.remove || []).map((r) => String(r.step._id)));
  if (p.outcome === 'repair') {
    for (const id of ids(item.keep)) if (!keepNow.has(id)) diffs.push(`${(item.keep.find((k) => String(k.stepId) === id) || {}).stage || 'A'} step ${id} was to be kept; ${removeNow.has(id) ? 'it is now removed (its copy has work since the report)' : 'it is not kept now'}.`);
    for (const id of ids(item.remove)) if (!removeNow.has(id)) diffs.push(`${(item.remove.find((k) => String(k.stepId) === id) || {}).stage || 'A'} step ${id} was to be removed; ${keepNow.has(id) ? 'it is now kept (work started on it since the report)' : 'it is not removed now'}.`);
    for (const id of keepNow) if (!ids(item.keep).has(id) && !ids(item.remove).has(id)) diffs.push(`Step ${id} is kept now but is not in the report file.`);
    for (const id of removeNow) if (!ids(item.keep).has(id) && !ids(item.remove).has(id)) diffs.push(`Step ${id} is removed now but is not in the report file.`);
  }
  return { compared: true, matches: diffs.length === 0, differences: diffs };
}

/** What Preview shows and downloads for one row. */
export function previewOf(p, expected) {
  const report = compareWithReport(p, expected);
  if (p.outcome === 'row_not_found') return { rowId: p.rowId, topic: null, outcome: p.outcome, keep: [], remove: [], after: [], report, differentFromReport: report.compared && !report.matches };
  const plan = p.row;
  return {
    rowId: p.rowId,
    topic: p.topic,
    publishDayIst: istDay(plan.postingDate),
    calendar: plan.calendar || null,
    outcome: p.outcome,
    fingerprint: p.fingerprint,
    keep: p.keep.map(stepView),
    remove: p.remove.map((r) => ({ ...stepView(r.step), keptStepId: String(r.keep._id), reason: r.reason })),
    conflicts: p.conflicts || [],
    changes: (p.updates || []).map((u) => ({ stepId: String(u.step._id), stage: u.step.stageKey, ...Object.fromEntries(Object.entries(u.set).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])) })),
    after: p.kept.map((s) => afterState(p, s)),
    progress: progressOf(p),
    report,
    differentFromReport: report.compared && !report.matches,
  };
}

/** Preview: reads only. `expected` (optional): the file made from the report, to compare with. */
export async function previewRows(db, rowIds, { expected = null } = {}) {
  const ids = checkRowIds(rowIds);
  const rows = [];
  for (const id of ids) rows.push(previewOf(planFor(id, await readRow(db, id)), expected));
  return {
    kind: 'repair-duplicate-steps-preview',
    generatedAt: new Date().toISOString(),
    database: db.databaseName,
    comparedWith: expected?.fromReport ? `report of ${expected.fromReport}` : expected ? 'report file' : null,
    summary: {
      rows: rows.length,
      toRepair: rows.filter((r) => r.outcome === 'repair').length,
      keep: rows.reduce((n, r) => n + r.keep.length, 0),
      remove: rows.reduce((n, r) => n + r.remove.length, 0),
      leftForYou: rows.filter((r) => r.outcome === 'more_than_one_copy_has_work').length,
      nothingToDo: rows.filter((r) => ['nothing_to_repair', 'row_not_found'].includes(r.outcome)).length,
      differentFromReport: rows.filter((r) => r.differentFromReport).length,
    },
    rows,
  };
}

// ---------------------------------------------------------------- claim (same as the app's)
async function claimRow(db, rowId) {
  const now = new Date();
  const res = await db.collection('contentpieces').updateOne(
    { _id: rowId, $or: [{ stageRepairClaimedAt: null }, { stageRepairClaimedAt: { $lt: new Date(now.getTime() - CLAIM_TTL_MS) } }] },
    { $set: { stageRepairClaimedAt: now } }
  );
  return res.matchedCount ? { rowId, at: now } : null;
}
async function renewClaim(db, claim) {
  const now = new Date();
  const res = await db.collection('contentpieces').updateOne({ _id: claim.rowId, stageRepairClaimedAt: claim.at }, { $set: { stageRepairClaimedAt: now } });
  if (res.matchedCount) claim.at = now;
  return Boolean(res.matchedCount);
}
const releaseClaim = (db, claim) => db.collection('contentpieces').updateOne({ _id: claim.rowId, stageRepairClaimedAt: claim.at }, { $set: { stageRepairClaimedAt: null } });

// ---------------------------------------------------------------- backup
/** Every record of the rows: the row, its steps, and everything linked to those steps. */
async function snapshotRows(db, plans) {
  const collections = {};
  const add = (coll, docs) => {
    const list = (collections[coll] ||= []);
    for (const d of docs) if (d && !list.some((x) => String(x._id) === String(d._id))) list.push(d);
  };
  for (const p of plans) {
    add('contentpieces', [await db.collection('contentpieces').findOne({ _id: new ObjectId(p.rowId) })]);
    const steps = await db.collection('workitems').find({ contentPieceId: new ObjectId(p.rowId) }).toArray();
    add('workitems', steps);
    const ids = steps.map((s) => s._id);
    add('workitems', await db.collection('workitems').find({ pausedBy: idIn(ids) }).toArray());
    for (const l of LINKS) add(l.coll, await db.collection(l.coll).find({ [l.field]: idIn(ids) }).toArray());
    const media = (collections.mediaitems || []).map((m) => m._id);
    if (media.length) add('mediamessages', await db.collection('mediamessages').find({ mediaItemId: idIn(media) }).toArray());
    add('activityevents', await db.collection('activityevents').find({ entityType: 'work_item', entityId: idIn(ids) }).toArray());
    add('notifications', await db.collection('notifications').find({ $or: [{ 'metadata.workItemId': idIn(ids) }, ...ids.map((id) => ({ link: linkRegex(id) }))] }).toArray());
  }
  return collections;
}

/** Backup kept in the database (the app): one document, changes pushed as they are made. */
export function databaseBackupStore(db, { actorId = null } = {}) {
  const coll = db.collection(BACKUP_COLLECTION);
  return {
    id: null,
    async start(backup) {
      const doc = { ...backup, actorId };
      const size = mongoose.mongo.BSON.calculateObjectSize(doc);
      if (size > 12 * 1024 * 1024) throw new Error('The backup would be too large; repair fewer rows at a time.');
      const res = await coll.insertOne(doc);
      this.id = res.insertedId;
      return String(res.insertedId);
    },
    async change(c) {
      const res = await coll.updateOne({ _id: this.id }, { $push: { changes: c } });
      if (!res.matchedCount) throw new Error('The backup could not be updated; stopped.');
    },
  };
}

// ---------------------------------------------------------------- applying one row
async function applyRow(db, p, store) {
  const rowId = new ObjectId(p.rowId);
  const claim = await claimRow(db, rowId);
  if (!claim) return { outcome: 'skipped_busy', note: "Another action is creating this row's steps. Preview again in a minute." };
  const record = (change) => store.change({ rowId: p.rowId, at: new Date(), ...change });
  let removed = 0;
  try {
    if (repairHooks.beforeRow) await repairHooks.beforeRow({ rowId: p.rowId, db });
    // Re-read with the claim held: any step that changed since the plan → the row is left alone.
    const now = await readRow(db, p.rowId);
    if (rowFingerprint(now.steps) !== p.fingerprint) return { outcome: 'skipped_changed', note: 'Its steps changed since Preview. Nothing in this row was changed; preview again.' };

    for (const r of p.remove) {
      if (!(await renewClaim(db, claim))) return { outcome: 'stopped_claim_lost', removed, note: 'The claim on the row was lost part way. Preview again.' };
      const s = r.step;
      // Removed only if still exactly as read (untouched); a step that starts meanwhile stays.
      const del = await db.collection('workitems').deleteOne({ _id: s._id, status: 'Not Started', startedAt: null, updatedAt: s.updatedAt });
      const stillNoWork = Object.keys((await linkedWork(db, [s._id])).get(String(s._id)) || {}).length === 0;
      if (!del.deletedCount || !stillNoWork) {
        if (del.deletedCount) await db.collection('workitems').insertOne(s.raw); // put it back: work arrived meanwhile
        return { outcome: 'stopped_changed', removed, note: `The ${s.stageKey} copy ${s._id} changed while it was being removed; it was left. Preview again.` };
      }
      removed += 1;
      await record({ op: 'delete', coll: 'workitems', id: s._id, keptId: r.keep._id });

      // What pointed at the removed copy now points at the kept one.
      const notes = await db.collection('notifications').find({ $or: [{ 'metadata.workItemId': idIn([s._id]) }, { link: linkRegex(s._id) }] }).toArray();
      for (const n of notes) {
        const twin = await db.collection('notifications').findOne({ _id: { $ne: n._id }, recipient: n.recipient, type: n.type, $or: [{ 'metadata.workItemId': idIn([r.keep._id]) }, { link: linkRegex(r.keep._id) }] });
        if (twin) {
          await db.collection('notifications').deleteOne({ _id: n._id });
          await record({ op: 'delete', coll: 'notifications', id: n._id, note: 'the same notice exists for the kept step' });
          continue;
        }
        const set = {};
        if (typeof n.link === 'string' && n.link.includes(String(s._id))) set.link = n.link.split(String(s._id)).join(String(r.keep._id));
        if (n.metadata && String(n.metadata.workItemId || '') === String(s._id)) set['metadata.workItemId'] = r.keep._id;
        if (Object.keys(set).length) {
          await db.collection('notifications').updateOne({ _id: n._id }, { $set: set });
          await record({ op: 'update', coll: 'notifications', id: n._id, before: pick(n, Object.keys(set)), after: set });
        }
      }
      for (const pr of await db.collection('pauserequests').find({ urgentStepId: idIn([s._id]) }).toArray()) {
        await db.collection('pauserequests').updateOne({ _id: pr._id }, { $set: { urgentStepId: r.keep._id } });
        await record({ op: 'update', coll: 'pauserequests', id: pr._id, before: { urgentStepId: pr.urgentStepId }, after: { urgentStepId: r.keep._id } });
      }
      for (const w of await db.collection('workitems').find({ pausedBy: idIn([s._id]) }).toArray()) {
        const next = [...new Map([...(w.pausedBy || []).map((x) => (String(x) === String(s._id) ? r.keep._id : x))].map((x) => [String(x), x])).values()];
        await db.collection('workitems').updateOne({ _id: w._id }, { $set: { pausedBy: next } });
        await record({ op: 'update', coll: 'workitems', id: w._id, before: { pausedBy: w.pausedBy }, after: { pausedBy: next } });
      }
      for (const l of await db.collection('editorlocks').find({ workItemId: idIn([s._id]) }).toArray()) {
        await db.collection('editorlocks').deleteOne({ _id: l._id });
        await record({ op: 'delete', coll: 'editorlocks', id: l._id });
      }
    }
    for (const u of p.updates) {
      await renewClaim(db, claim);
      const res = await db.collection('workitems').updateOne({ _id: u.step._id, updatedAt: u.step.updatedAt }, { $set: u.set });
      if (!res.matchedCount) return { outcome: 'stopped_changed', removed, note: `The kept ${u.step.stageKey} step changed while repairing. Preview again.` };
      await record({ op: 'update', coll: 'workitems', id: u.step._id, before: pick(u.step.raw, Object.keys(u.set)), after: u.set });
    }
    return { outcome: 'repaired', removed };
  } finally {
    await releaseClaim(db, claim);
  }
}

function pick(doc, keys) {
  const out = {};
  for (const k of keys) {
    const v = k.split('.').reduce((o, part) => (o == null ? undefined : o[part]), doc);
    out[k] = v === undefined ? null : v;
  }
  return out;
}

/** Anything that still points at one of the removed steps (should be none after a repair). */
export async function stillPointingAt(db, removedIds) {
  if (!removedIds.length) return [];
  const found = [];
  const ids = idIn(removedIds);
  const look = async (coll, filter, what) => {
    for (const d of await db.collection(coll).find(filter, { projection: { _id: 1 } }).toArray()) found.push({ coll, id: String(d._id), what });
  };
  await look('workitems', { _id: ids }, 'the removed step itself');
  await look('workitems', { pausedBy: ids }, 'a step paused by it');
  for (const l of LINKS) await look(l.coll, { [l.field]: ids }, l.field);
  await look('notifications', { $or: [{ 'metadata.workItemId': ids }, ...removedIds.map((id) => ({ link: linkRegex(id) }))] }, 'a notification');
  return found;
}

/**
 * Repair: for each row, the current plan is applied only if its fingerprint is the one Preview gave.
 * `store`: where the backup goes (databaseBackupStore, or the script's file store).
 */
export async function repairRows(db, rowIds, { fingerprints = {}, store }) {
  const ids = checkRowIds(rowIds);
  const results = [];
  const plans = [];
  for (const id of ids) {
    const p = planFor(id, await readRow(db, id));
    const base = { rowId: id, topic: p.topic || null };
    if (p.outcome !== 'repair') {
      results.push({ ...base, outcome: p.outcome, note: p.outcome === 'more_than_one_copy_has_work' ? 'More than one copy has work. Nothing in this row was changed; decide by hand.' : 'Nothing to do.' });
    } else if (fingerprints[id] !== p.fingerprint) {
      results.push({ ...base, outcome: 'skipped_changed', note: fingerprints[id] ? 'Its steps changed since Preview. Nothing in this row was changed; preview again.' : 'Not previewed. Preview it first.' });
    } else {
      plans.push(p);
      results.push(base);
    }
  }
  let backupId = null;
  if (plans.length) {
    backupId = await store.start({ kind: BACKUP_KIND, version: 1, database: db.databaseName, createdAt: new Date(), rows: plans.map((p) => p.rowId), collections: await snapshotRows(db, plans), changes: [] });
    for (const p of plans) {
      const r = await applyRow(db, p, store);
      const entry = results.find((x) => x.rowId === p.rowId);
      Object.assign(entry, r, r.outcome === 'repaired' ? { progress: progressOf(p), keep: p.keep.map(stepView), remove: p.remove.map((x) => stepView(x.step)) } : {});
    }
  }
  const removedIds = results.flatMap((r) => (r.outcome === 'repaired' ? r.remove.map((s) => s.stepId) : []));
  return {
    kind: 'repair-duplicate-steps-result',
    finishedAt: new Date().toISOString(),
    database: db.databaseName,
    backupId,
    summary: {
      rows: results.length,
      repaired: results.filter((r) => r.outcome === 'repaired').length,
      stepsRemoved: removedIds.length,
      skipped: results.filter((r) => r.outcome !== 'repaired').length,
    },
    results,
    stillPointingAtRemoved: await stillPointingAt(db, removedIds),
  };
}

// ---------------------------------------------------------------- restore (undo)
/** Step fields that, when different from what the repair left, mean someone worked on the row since. */
const WATCHED_FIELDS = ['status', 'ownerId', 'startedAt', 'submittedAt', 'resubmittedAt', 'decisionAt', 'changesRequestedAt', 'approvedAt', 'postedAt', 'unlockedAt', 'isLocked', 'isSkipped', 'deadline', 'dueDate', 'stageOrder', 'stageKey', 'updatedAt'];
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Why a row can no longer be undone safely: what changed in it since the repair (its steps' status,
 * owner, dates, locks; steps added or gone; submissions, files, comments, ratings and other work on
 * its steps). Empty when the row is exactly as the repair left it.
 */
async function rowChangesSinceRepair(db, backup, rowId, rowChanges) {
  const reasons = [];
  const removed = new Set(rowChanges.filter((c) => c.op === 'delete' && c.coll === 'workitems').map((c) => String(c.id)));
  const expected = new Map(
    (backup.collections?.workitems || []).filter((s) => String(s.contentPieceId) === rowId && !removed.has(String(s._id))).map((s) => [String(s._id), { ...s }])
  );
  for (const c of rowChanges) if (c.op === 'update' && c.coll === 'workitems' && expected.has(String(c.id))) Object.assign(expected.get(String(c.id)), c.after);
  const now = await db.collection('workitems').find({ contentPieceId: new ObjectId(rowId) }).toArray();
  const nowById = new Map(now.map((s) => [String(s._id), s]));
  for (const [id, exp] of expected) {
    const cur = nowById.get(id);
    if (!cur) { reasons.push(`The ${exp.stageKey} step ${id} is gone.`); continue; }
    const diff = WATCHED_FIELDS.filter((f) => !sameValue(cur[f], exp[f]));
    if ((cur.rounds || []).length !== (exp.rounds || []).length) diff.push('rounds');
    if (diff.length) reasons.push(`The ${exp.stageKey} step changed (${diff.join(', ')}).`);
  }
  for (const s of now) if (!expected.has(String(s._id))) reasons.push(`A ${s.stageKey} step was ${removed.has(String(s._id)) ? 'put back' : 'added'} since the repair.`);
  const ids = [...expected.keys()];
  if (ids.length) {
    for (const l of LINKS.filter((x) => x.work)) {
      const before = new Set((backup.collections?.[l.coll] || []).filter((d) => expected.has(String(d[l.field]))).map((d) => String(d._id)));
      const cur = await db.collection(l.coll).find({ [l.field]: idIn(ids) }, { projection: { _id: 1 } }).toArray();
      if (cur.length !== before.size || cur.some((d) => !before.has(String(d._id)))) reasons.push(`Its ${l.label} changed.`);
    }
  }
  return reasons;
}

/**
 * Undo a repair from its backup (the stored document or the script's file), row by row. Dry run
 * unless confirm. A row in which anything changed since the repair is skipped whole (nothing in it
 * is changed) and the reasons are listed; a row already undone is left as it is.
 */
export async function restoreBackup(db, backup, { confirm = false } = {}) {
  if (!backup || backup.kind !== BACKUP_KIND) throw new Error('Not a backup of the duplicate steps repair.');
  if (backup.database !== db.databaseName) throw new Error(`The backup is of "${backup.database}", not "${db.databaseName}".`);
  const docOf = (coll, id) => (backup.collections?.[coll] || []).find((d) => String(d._id) === String(id));
  const out = { confirm, rows: [], restored: 0, alreadyThere: 0, conflicts: [], actions: [] };
  // With the one-step-per-stage rule active, a removed copy cannot be put back next to its kept twin.
  const ruleActive = (await db.collection('workitems').indexes().catch(() => [])).some((ix) => ix.name === STEP_STAGE_INDEX_NAME);
  for (const rowId of (backup.rows || []).map(String)) {
    const topic = docOf('contentpieces', rowId)?.topic || null;
    const rowChanges = (backup.changes || []).filter((c) => String(c.rowId) === rowId);
    const entry = { rowId, topic, outcome: null, reasons: [], restored: 0 };
    out.rows.push(entry);
    if (!rowChanges.length) { entry.outcome = 'nothing_to_undo'; continue; }
    const removedSteps = rowChanges.filter((c) => c.op === 'delete' && c.coll === 'workitems');
    const present = await db.collection('workitems').countDocuments({ _id: { $in: removedSteps.map((c) => c.id) } });
    if (removedSteps.length && present === removedSteps.length) { entry.outcome = 'already_undone'; out.alreadyThere += removedSteps.length; continue; }
    if (ruleActive && removedSteps.length) {
      entry.outcome = 'skipped_rule_active';
      entry.reasons = ['The one-step-per-stage database rule is active, so the removed copies cannot be put back. Nothing in this row was changed.'];
      out.conflicts.push({ rowId, topic, why: entry.reasons[0] });
      continue;
    }
    entry.reasons = await rowChangesSinceRepair(db, backup, rowId, rowChanges);
    if (entry.reasons.length) {
      entry.outcome = 'skipped_changed';
      out.conflicts.push({ rowId, topic, why: entry.reasons.join(' ') });
      continue;
    }
    const claim = confirm ? await claimRow(db, new ObjectId(rowId)) : null;
    if (confirm && !claim) { entry.outcome = 'skipped_busy'; entry.reasons = ["Another action is creating this row's steps. Try again in a minute."]; continue; }
    try {
      for (const c of [...rowChanges].reverse()) {
        const coll = db.collection(c.coll);
        if (c.op === 'delete') {
          const doc = docOf(c.coll, c.id);
          if (!doc) { out.conflicts.push({ rowId, coll: c.coll, id: String(c.id), why: 'not in the backup' }); continue; }
          if (await coll.findOne({ _id: doc._id })) { out.alreadyThere += 1; continue; }
          out.actions.push(`put back ${c.coll} ${c.id}`);
          if (confirm) await coll.insertOne(doc);
          entry.restored += 1;
        } else {
          // Only if it still holds what the repair wrote (never undo a later change).
          const match = { _id: c.id, ...c.after };
          if (!(await coll.findOne(match))) {
            out.conflicts.push({ rowId, coll: c.coll, id: String(c.id), why: 'changed since the repair; left as it is' });
            continue;
          }
          out.actions.push(`undo ${c.coll} ${c.id}: ${Object.keys(c.before).join(', ')}`);
          if (confirm) await coll.updateOne(match, { $set: c.before });
          entry.restored += 1;
        }
      }
    } finally {
      if (claim) await releaseClaim(db, claim);
    }
    entry.outcome = confirm ? 'restored' : 'would_restore';
    out.restored += entry.restored;
  }
  return out;
}
