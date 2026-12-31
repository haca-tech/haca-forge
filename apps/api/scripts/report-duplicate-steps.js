#!/usr/bin/env node
/**
 * READ-ONLY report: plan rows whose work has the same step (stage) more than once.
 *
 * It only reads (find, aggregate, countDocuments). It never writes, creates indexes or collections.
 * By default it refuses to run unless the database user is read-only, so a mistake cannot write.
 *
 * Connection: the REPORT_MONGODB_URI environment variable only (never .env, never MONGODB_URI, never
 * an argument). The connection string is never printed.
 *
 *   node apps/api/scripts/report-duplicate-steps.js [--json <file>] [--row "<topic text>"] [--allow-write-user]
 *
 *   --json <file>       also write the full report as JSON (keep it outside the repo)
 *   --row "<text>"      the row whose approval history to show (default: "Data project presentation")
 *   --allow-write-user  run even if the database user can write (the script still only reads)
 *
 * Sections: 1. rows with a repeated stage, every step with its work; 2. duplicate rows (works) made
 * from one plan row; 3. the approval history of the named row.
 */
import fs from 'node:fs';
import mongoose from 'mongoose';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const JSON_OUT = opt('--json');
const ROW_TEXT = opt('--row') || 'Data project presentation';

const uri = process.env.REPORT_MONGODB_URI;
if (!uri) {
  console.error('Set REPORT_MONGODB_URI (a read-only database user). Nothing was read.');
  process.exit(2);
}

const WRITE_ACTIONS = new Set(['insert', 'update', 'remove', 'createIndex', 'dropIndex', 'createCollection', 'dropCollection', 'dropDatabase', 'renameCollectionSameDB', 'collMod', 'convertToCapped', 'bypassDocumentValidation']);
const fmt = (d) => (d ? new Date(d).toISOString().replace('T', ' ').slice(0, 23) + 'Z' : '-');
const istDay = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 36e5).toISOString().slice(0, 10) : '-');
const idStr = (v) => (v == null ? null : String(v));
const workflowOf = (r) => {
  if (r.contentType === 'Reel') return r.needsScript && r.needsShoot ? 'Full' : r.needsShoot ? 'Shoot + Edit' : 'Edit only';
  if (r.contentType === 'Other' && Array.isArray(r.customStages) && r.customStages.length) return `Custom (${r.customStages.join(', ')})`;
  return r.needsContent === false ? 'Design only' : 'Content + Design';
};

async function assertReadOnly(db) {
  const status = await db.command({ connectionStatus: 1, showPrivileges: true });
  const info = status.authInfo || {};
  if (!(info.authenticatedUsers || []).length) {
    const local = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri);
    if (!local && !flag('--allow-write-user')) throw new Error('Could not confirm a read-only user (no authenticated user). Stopped before reading.');
    return 'local, no authentication';
  }
  const writes = new Set();
  for (const p of info.authenticatedUserPrivileges || []) for (const a of p.actions || []) if (WRITE_ACTIONS.has(a)) writes.add(a);
  if (writes.size && !flag('--allow-write-user')) {
    throw new Error(`This database user can write (${[...writes].slice(0, 4).join(', ')}…). Use a read-only user. Stopped before reading.`);
  }
  return writes.size ? 'user CAN write (allowed by flag; this script still only reads)' : 'read-only user';
}

async function main() {
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, readPreference: 'secondaryPreferred', appName: 'report-duplicate-steps' });
  const db = mongoose.connection.db;
  const access = await assertReadOnly(db);
  const C = (n) => db.collection(n);
  const out = { generatedAt: new Date().toISOString(), database: db.databaseName, access, duplicateStageRows: [], duplicateRows: [], rowHistory: null };
  console.log(`Database: ${db.databaseName} (${access}). Read only.\n`);

  // People, plans: names only (no email or phone in the report).
  const nameCache = new Map();
  const personName = async (id) => {
    if (!id) return null;
    const k = String(id);
    if (!nameCache.has(k)) nameCache.set(k, (await C('people').findOne({ _id: id }, { projection: { name: 1 } }))?.name || `(unknown ${k})`);
    return nameCache.get(k);
  };

  // 1. Rows with the same stage more than once (all months, all calendars).
  const groups = await C('workitems').aggregate([
    { $match: { contentPieceId: { $ne: null }, stageKey: { $ne: null } } },
    { $group: { _id: { row: '$contentPieceId', stage: '$stageKey' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
    { $group: { _id: '$_id.row', stages: { $push: { stage: '$_id.stage', n: '$n' } } } },
  ]).toArray();

  console.log(`=== 1. Rows with a repeated step: ${groups.length} ===\n`);
  for (const g of groups) {
    const row = await C('contentpieces').findOne({ _id: g._id });
    const plan = row?.planId ? await C('calendarplans').findOne({ _id: row.planId }, { projection: { code: 1, title: 1, calendar: 1, periodStart: 1, kind: 1 } }) : null;
    const steps = await C('workitems').find({ contentPieceId: g._id }).sort({ stageOrder: 1, createdAt: 1 }).toArray();
    const stepRows = [];
    for (const s of steps) {
      const subs = await C('submissions').find({ workItemId: s._id }, { projection: { version: 1, status: 1, files: 1, linkUrl: 1, createdAt: 1 } }).toArray();
      const filesCount = subs.reduce((n, x) => n + (Array.isArray(x.files) ? x.files.length : 0) + (x.linkUrl ? 1 : 0), 0);
      const [comments, feedback, ratings, help, pause, blockers, overrides, notices, activity] = await Promise.all([
        C('submissioncomments').countDocuments({ workItemId: s._id }),
        C('feedbackentries').countDocuments({ workItemId: s._id }),
        C('ratings').countDocuments({ workItemId: s._id }),
        C('helprequests').countDocuments({ workItemId: s._id }),
        C('pauserequests').countDocuments({ workItemId: s._id }),
        C('blockers').countDocuments({ workItemId: s._id }),
        C('assignment_overrides').countDocuments({ workItemId: s._id }),
        C('notifications').countDocuments({ 'metadata.workItemId': { $in: [s._id, String(s._id)] } }),
        C('activityevents').countDocuments({ entityType: 'work_item', entityId: { $in: [s._id, String(s._id)] } }),
      ]);
      const hasWork = Boolean(s.startedAt || s.submittedAt || subs.length || filesCount || comments || feedback || ratings || help || pause || blockers || (s.rounds || []).length || !['Not Started'].includes(s.status));
      stepRows.push({
        stepId: idStr(s._id), stage: s.stageKey, stageOrder: s.stageOrder, status: s.status, isLocked: Boolean(s.isLocked), isSkipped: Boolean(s.isSkipped),
        owner: await personName(s.ownerId), ownerId: idStr(s.ownerId), dueDayIst: istDay(s.dueDate || s.deadline),
        createdAt: s.createdAt, unlockedAt: s.unlockedAt || null, startedAt: s.startedAt || null, submittedAt: s.submittedAt || null, approvedAt: s.approvedAt || null,
        rounds: (s.rounds || []).length, submissions: subs.map((x) => ({ id: idStr(x._id), version: x.version, status: x.status, files: (x.files || []).length + (x.linkUrl ? 1 : 0), at: x.createdAt })),
        files: filesCount, comments: comments + feedback, ratings, helpRequests: help, pauseRequests: pause, blockers, ownerChanges: overrides, notifications: notices, activityEvents: activity,
        hasWork,
      });
    }
    // Copies of one stage: the first and last creation time, to tell a same-moment race from a later re-creation.
    const byStage = {};
    for (const s of stepRows) (byStage[s.stage] ||= []).push(s);
    const repeated = Object.entries(byStage).filter(([, l]) => l.length > 1).map(([stage, l]) => {
      const times = l.map((x) => new Date(x.createdAt).getTime()).sort((a, b) => a - b);
      const worked = l.filter((x) => x.hasWork).length;
      return { stage, copies: l.length, createdSpreadSeconds: (times[times.length - 1] - times[0]) / 1000, copiesWithWork: worked, repairPreview: worked <= 1 ? 'one copy can stay, the untouched copies can go' : 'MORE THAN ONE COPY HAS WORK: leave for a person to decide' };
    });
    const entry = {
      rowId: idStr(g._id), topic: row?.topic ?? '(row missing)', plan: plan ? `${plan.code || ''} ${plan.title || ''}`.trim() : '(plan missing)', planId: idStr(row?.planId),
      calendar: row?.calendar || plan?.calendar || '-', contentType: row?.contentType, workflow: row ? workflowOf(row) : '-', rowStatus: row?.rowStatus, stagesGenerated: row?.stagesGenerated,
      publishDayIst: istDay(row?.postingDate), approvedAt: row?.updatedAt, steps: stepRows, repeated,
    };
    out.duplicateStageRows.push(entry);

    console.log(`Row ${entry.rowId}  "${entry.topic}"`);
    console.log(`  Plan: ${entry.plan} | calendar ${entry.calendar} | ${entry.contentType}, ${entry.workflow} | publish ${entry.publishDayIst} | row ${entry.rowStatus}, stagesGenerated=${entry.stagesGenerated}`);
    for (const s of stepRows) {
      console.log(`  - ${s.stepId} #${s.stageOrder} ${s.stage.padEnd(7)} ${String(s.status).padEnd(18)} ${s.isLocked ? 'locked  ' : 'unlocked'} owner=${s.owner || '-'} due=${s.dueDayIst} created=${fmt(s.createdAt)} unlocked=${fmt(s.unlockedAt)} started=${fmt(s.startedAt)} subs=${s.submissions.length} files=${s.files} comments=${s.comments} ratings=${s.ratings} help=${s.helpRequests} pause=${s.pauseRequests} blockers=${s.blockers} notices=${s.notifications} ${s.hasWork ? 'HAS WORK' : 'untouched'}`);
    }
    for (const r of repeated) console.log(`  > ${r.stage}: ${r.copies} copies, created ${r.createdSpreadSeconds}s apart, ${r.copiesWithWork} with work -> ${r.repairPreview}`);
    console.log('');
  }

  // 2. Duplicate rows (works) made from one plan row: same plan, topic, type and publish day.
  const dupRows = await C('contentpieces').aggregate([
    { $group: { _id: { plan: '$planId', topic: '$topic', type: '$contentType', day: { $dateToString: { format: '%Y-%m-%d', date: '$postingDate', timezone: '+05:30' } } }, ids: { $push: '$_id' }, statuses: { $push: '$rowStatus' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
  ]).toArray();
  console.log(`=== 2. Duplicate rows (works) from one plan row: ${dupRows.length} ===\n`);
  for (const d of dupRows) {
    const counts = [];
    for (const id of d.ids) counts.push(await C('workitems').countDocuments({ contentPieceId: id }));
    const e = { planId: idStr(d._id.plan), topic: d._id.topic, contentType: d._id.type, publishDayIst: d._id.day, rowIds: d.ids.map(idStr), rowStatuses: d.statuses, stepsPerRow: counts };
    out.duplicateRows.push(e);
    console.log(`  "${e.topic}" (${e.contentType}, ${e.publishDayIst}) plan ${e.planId}: rows ${e.rowIds.join(', ')} | statuses ${e.rowStatuses.join(', ')} | steps ${counts.join(', ')}`);
  }
  console.log('');

  // 3. Approval history of the named row (row history, plan decisions around it, its steps' activity).
  const escaped = ROW_TEXT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = await C('contentpieces').find({ topic: { $regex: escaped, $options: 'i' } }).toArray();
  console.log(`=== 3. Approval history of rows matching "${ROW_TEXT}": ${named.length} ===\n`);
  out.rowHistory = [];
  for (const row of named) {
    const rowEvents = await C('activityevents').find({ entityType: 'content_piece', entityId: { $in: [row._id, String(row._id)] } }).sort({ timestamp: 1 }).toArray();
    const steps = await C('workitems').find({ contentPieceId: row._id }, { projection: { _id: 1, stageKey: 1, createdAt: 1 } }).sort({ createdAt: 1 }).toArray();
    const first = steps[0]?.createdAt ? new Date(steps[0].createdAt) : row.updatedAt;
    const from = new Date(new Date(first).getTime() - 2 * 36e5);
    const to = new Date(new Date(first).getTime() + 2 * 36e5);
    const planEvents = await C('activityevents').find({ entityType: 'calendar_plan', entityId: { $in: [row.planId, String(row.planId)] }, timestamp: { $gte: from, $lte: to } }).sort({ timestamp: 1 }).toArray();
    const stepEvents = await C('activityevents').find({ entityType: 'work_item', entityId: { $in: steps.flatMap((s) => [s._id, String(s._id)]) } }).sort({ timestamp: 1 }).toArray();
    const show = async (e) => ({ at: e.timestamp, action: e.action, by: await personName(e.actorId), entity: `${e.entityType}:${idStr(e.entityId)}`, from: e.fromStatus || null, to: e.toStatus || null, metadata: e.metadata || {} });
    const h = { rowId: idStr(row._id), topic: row.topic, rowStatus: row.rowStatus, stepCreatedAt: steps.map((s) => ({ id: idStr(s._id), stage: s.stageKey, at: s.createdAt })), rowEvents: await Promise.all(rowEvents.map(show)), planEventsWithin2h: await Promise.all(planEvents.map(show)), stepEvents: await Promise.all(stepEvents.map(show)) };
    out.rowHistory.push(h);
    console.log(`Row ${h.rowId} "${h.topic}" (${h.rowStatus})`);
    console.log('  Steps created:'); for (const s of h.stepCreatedAt) console.log(`    ${fmt(s.at)}  ${s.stage}  ${s.id}`);
    console.log('  Row history:'); for (const e of h.rowEvents) console.log(`    ${fmt(e.at)}  ${e.action}  by ${e.by || '-'}`);
    console.log('  Plan decisions within 2 hours of the first step:'); for (const e of h.planEventsWithin2h) console.log(`    ${fmt(e.at)}  ${e.action}  by ${e.by || '-'}  ${JSON.stringify(e.metadata)}`);
    console.log('  Step activity:'); for (const e of h.stepEvents) console.log(`    ${fmt(e.at)}  ${e.action}  ${e.entity}  by ${e.by || '-'}${e.from || e.to ? `  ${e.from || ''} -> ${e.to || ''}` : ''}`);
    console.log('');
  }

  console.log(`Summary: ${out.duplicateStageRows.length} row(s) with a repeated step, ${out.duplicateStageRows.reduce((n, r) => n + r.repeated.filter((x) => x.copiesWithWork > 1).length, 0)} stage(s) where more than one copy has work, ${out.duplicateRows.length} duplicate row group(s).`);
  if (JSON_OUT) {
    fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 2));
    console.log(`Full report written to ${JSON_OUT}`);
  }
}

main()
  .catch((err) => {
    // Never echo the connection string (driver errors can include the host; not the password).
    console.error(`Stopped: ${String(err.message || err).replace(/mongodb(\+srv)?:\/\/[^\s]+/g, 'mongodb://<hidden>')}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect().catch(() => {}));
