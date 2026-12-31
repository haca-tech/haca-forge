/**
 * TEMPORARY (duplicate workflow steps repair, see docs/PROGRESS.md). Remove after the repair,
 * together with the admin maintenance route, the Settings button and the script's import.
 *
 * READ-ONLY report: plan rows whose work has the same step (stage) more than once. Shared by
 * scripts/report-duplicate-steps.js and GET /api/admin/maintenance/duplicate-steps, so both give
 * the same output. It only reads (find, aggregate, countDocuments) on the raw collections: it never
 * writes, creates indexes or collections. People appear by name only; any email or phone number in
 * free-form fields (activity metadata) is hidden, and no connection details are included.
 *
 * Sections: 1. rows with a repeated stage, every step with its work; 2. duplicate rows (works) made
 * from one plan row; 3. the approval history of the named row.
 */

import { stepStageIndexStatus } from '../workItems/stepStageIndex.js';

export const DEFAULT_ROW_TEXT = 'Data project presentation';

const fmt = (d) => (d ? new Date(d).toISOString().replace('T', ' ').slice(0, 23) + 'Z' : '-');
const istDay = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 36e5).toISOString().slice(0, 10) : '-');
const idStr = (v) => (v == null ? null : String(v));
const workflowOf = (r) => {
  if (r.contentType === 'Reel') return r.needsScript && r.needsShoot ? 'Full' : r.needsShoot ? 'Shoot + Edit' : 'Edit only';
  if (r.contentType === 'Other' && Array.isArray(r.customStages) && r.customStages.length) return `Custom (${r.customStages.join(', ')})`;
  return r.needsContent === false ? 'Design only' : 'Content + Design';
};

const CONTACT_KEY = /email|phone|mobile|whatsapp|contact/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// 10 to 13 digits, optionally with spaces or dashes between them. Dates and times are not phone
// numbers: a match containing 2026-12-31, or followed by a colon (11:44), is kept as it is.
const PHONE = /(?<![\w:.-])\+?\d(?:[\s-]?\d){9,12}(?![\w:.-])/g;
const hidePhone = (m) => (/\d{4}-\d{2}-\d{2}/.test(m) ? m : '<phone hidden>');

/** A copy of free-form data with contact keys dropped and emails / phone numbers hidden. */
export function withoutContact(value) {
  if (typeof value === 'string') return value.replace(EMAIL, '<email hidden>').replace(PHONE, hidePhone);
  if (Array.isArray(value)) return value.map(withoutContact);
  if (value && typeof value === 'object' && !(value instanceof Date) && value.constructor?.name !== 'ObjectId') {
    const out = {};
    for (const [k, v] of Object.entries(value)) if (!CONTACT_KEY.test(k)) out[k] = withoutContact(v);
    return out;
  }
  return value;
}

/**
 * Build the report from a connected database (a native Db: mongoose.connection.db).
 * `access` is copied into the result as given (the script's read-only check, or the route's note).
 */
export async function buildDuplicateStepsReport(db, { rowText = DEFAULT_ROW_TEXT, access = null } = {}) {
  const C = (n) => db.collection(n);
  const out = { generatedAt: new Date().toISOString(), database: db.databaseName, access, stepStageIndex: await stepStageIndexStatus(db), duplicateStageRows: [], duplicateRows: [], rowHistory: null };

  // People: names only (no email or phone in the report).
  const nameCache = new Map();
  const personName = async (id) => {
    if (!id) return null;
    const k = String(id);
    if (!nameCache.has(k)) nameCache.set(k, (await C('users').findOne({ _id: id }, { projection: { name: 1 } }))?.name || `(unknown ${k})`);
    return nameCache.get(k);
  };

  // 1. Rows with the same stage more than once (all months, all calendars).
  const groups = await C('workitems').aggregate([
    { $match: { contentPieceId: { $ne: null }, stageKey: { $ne: null } } },
    { $group: { _id: { row: '$contentPieceId', stage: '$stageKey' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
    { $group: { _id: '$_id.row', stages: { $push: { stage: '$_id.stage', n: '$n' } } } },
    { $sort: { _id: 1 } },
  ]).toArray();

  for (const g of groups) {
    const row = await C('contentpieces').findOne({ _id: g._id });
    const plan = row?.planId ? await C('calendarplans').findOne({ _id: row.planId }, { projection: { code: 1, title: 1, calendar: 1, periodStart: 1, kind: 1 } }) : null;
    const steps = await C('workitems').find({ contentPieceId: g._id }).sort({ stageOrder: 1, createdAt: 1, _id: 1 }).toArray();
    const stepRows = [];
    for (const s of steps) {
      const subs = await C('submissions').find({ workItemId: s._id }, { projection: { version: 1, status: 1, files: 1, linkUrl: 1, createdAt: 1 } }).sort({ createdAt: 1, _id: 1 }).toArray();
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
    out.duplicateStageRows.push({
      rowId: idStr(g._id), topic: row?.topic ?? '(row missing)', plan: plan ? `${plan.code || ''} ${plan.title || ''}`.trim() : '(plan missing)', planId: idStr(row?.planId),
      calendar: row?.calendar || plan?.calendar || '-', contentType: row?.contentType, workflow: row ? workflowOf(row) : '-', rowStatus: row?.rowStatus, stagesGenerated: row?.stagesGenerated,
      publishDayIst: istDay(row?.postingDate), approvedAt: row?.updatedAt, steps: stepRows, repeated,
    });
  }

  // 2. Duplicate rows (works) made from one plan row: same plan, topic, type and publish day.
  const dupRows = await C('contentpieces').aggregate([
    { $group: { _id: { plan: '$planId', topic: '$topic', type: '$contentType', day: { $dateToString: { format: '%Y-%m-%d', date: '$postingDate', timezone: '+05:30' } } }, ids: { $push: '$_id' }, statuses: { $push: '$rowStatus' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
    { $sort: { '_id.plan': 1, '_id.topic': 1, '_id.day': 1 } },
  ]).toArray();
  for (const d of dupRows) {
    const counts = [];
    for (const id of d.ids) counts.push(await C('workitems').countDocuments({ contentPieceId: id }));
    out.duplicateRows.push({ planId: idStr(d._id.plan), topic: d._id.topic, contentType: d._id.type, publishDayIst: d._id.day, rowIds: d.ids.map(idStr), rowStatuses: d.statuses, stepsPerRow: counts });
  }

  // 3. Approval history of the named row (row history, plan decisions around it, its steps' activity).
  const escaped = String(rowText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = await C('contentpieces').find({ topic: { $regex: escaped, $options: 'i' } }).sort({ _id: 1 }).toArray();
  out.rowHistory = [];
  for (const row of named) {
    const rowEvents = await C('activityevents').find({ entityType: 'content_piece', entityId: { $in: [row._id, String(row._id)] } }).sort({ timestamp: 1, _id: 1 }).toArray();
    const steps = await C('workitems').find({ contentPieceId: row._id }, { projection: { _id: 1, stageKey: 1, createdAt: 1 } }).sort({ createdAt: 1, _id: 1 }).toArray();
    const first = steps[0]?.createdAt ? new Date(steps[0].createdAt) : row.updatedAt;
    const from = new Date(new Date(first).getTime() - 2 * 36e5);
    const to = new Date(new Date(first).getTime() + 2 * 36e5);
    const planEvents = await C('activityevents').find({ entityType: 'calendar_plan', entityId: { $in: [row.planId, String(row.planId)] }, timestamp: { $gte: from, $lte: to } }).sort({ timestamp: 1, _id: 1 }).toArray();
    const stepEvents = await C('activityevents').find({ entityType: 'work_item', entityId: { $in: steps.flatMap((s) => [s._id, String(s._id)]) } }).sort({ timestamp: 1, _id: 1 }).toArray();
    const show = async (e) => ({ at: e.timestamp, action: e.action, by: await personName(e.actorId), entity: `${e.entityType}:${idStr(e.entityId)}`, from: e.fromStatus || null, to: e.toStatus || null, metadata: withoutContact(e.metadata || {}) });
    out.rowHistory.push({ rowId: idStr(row._id), topic: row.topic, rowStatus: row.rowStatus, stepCreatedAt: steps.map((s) => ({ id: idStr(s._id), stage: s.stageKey, at: s.createdAt })), rowEvents: await Promise.all(rowEvents.map(show)), planEventsWithin2h: await Promise.all(planEvents.map(show)), stepEvents: await Promise.all(stepEvents.map(show)) });
  }
  return out;
}

/** The report as the text lines the script prints (sections 1-3 and the summary). */
export function formatDuplicateStepsReport(out, { rowText = DEFAULT_ROW_TEXT } = {}) {
  const lines = [];
  const log = (s = '') => lines.push(s);
  if (out.stepStageIndex) log(`Database rule (one step per stage): ${out.stepStageIndex.status}${out.stepStageIndex.reason ? ` (${out.stepStageIndex.reason})` : ''}`);
  log();
  log(`=== 1. Rows with a repeated step: ${out.duplicateStageRows.length} ===`);
  log();
  for (const entry of out.duplicateStageRows) {
    log(`Row ${entry.rowId}  "${entry.topic}"`);
    log(`  Plan: ${entry.plan} | calendar ${entry.calendar} | ${entry.contentType}, ${entry.workflow} | publish ${entry.publishDayIst} | row ${entry.rowStatus}, stagesGenerated=${entry.stagesGenerated}`);
    for (const s of entry.steps) {
      log(`  - ${s.stepId} #${s.stageOrder} ${s.stage.padEnd(7)} ${String(s.status).padEnd(18)} ${s.isLocked ? 'locked  ' : 'unlocked'} owner=${s.owner || '-'} due=${s.dueDayIst} created=${fmt(s.createdAt)} unlocked=${fmt(s.unlockedAt)} started=${fmt(s.startedAt)} subs=${s.submissions.length} files=${s.files} comments=${s.comments} ratings=${s.ratings} help=${s.helpRequests} pause=${s.pauseRequests} blockers=${s.blockers} notices=${s.notifications} ${s.hasWork ? 'HAS WORK' : 'untouched'}`);
    }
    for (const r of entry.repeated) log(`  > ${r.stage}: ${r.copies} copies, created ${r.createdSpreadSeconds}s apart, ${r.copiesWithWork} with work -> ${r.repairPreview}`);
    log();
  }
  log(`=== 2. Duplicate rows (works) from one plan row: ${out.duplicateRows.length} ===`);
  log();
  for (const e of out.duplicateRows) {
    log(`  "${e.topic}" (${e.contentType}, ${e.publishDayIst}) plan ${e.planId}: rows ${e.rowIds.join(', ')} | statuses ${e.rowStatuses.join(', ')} | steps ${e.stepsPerRow.join(', ')}`);
  }
  log();
  log(`=== 3. Approval history of rows matching "${rowText}": ${out.rowHistory.length} ===`);
  log();
  for (const h of out.rowHistory) {
    log(`Row ${h.rowId} "${h.topic}" (${h.rowStatus})`);
    log('  Steps created:'); for (const s of h.stepCreatedAt) log(`    ${fmt(s.at)}  ${s.stage}  ${s.id}`);
    log('  Row history:'); for (const e of h.rowEvents) log(`    ${fmt(e.at)}  ${e.action}  by ${e.by || '-'}`);
    log('  Plan decisions within 2 hours of the first step:'); for (const e of h.planEventsWithin2h) log(`    ${fmt(e.at)}  ${e.action}  by ${e.by || '-'}  ${JSON.stringify(e.metadata)}`);
    log('  Step activity:'); for (const e of h.stepEvents) log(`    ${fmt(e.at)}  ${e.action}  ${e.entity}  by ${e.by || '-'}${e.from || e.to ? `  ${e.from || ''} -> ${e.to || ''}` : ''}`);
    log();
  }
  log(`Summary: ${out.duplicateStageRows.length} row(s) with a repeated step, ${out.duplicateStageRows.reduce((n, r) => n + r.repeated.filter((x) => x.copiesWithWork > 1).length, 0)} stage(s) where more than one copy has work, ${out.duplicateRows.length} duplicate row group(s).`);
  return lines;
}
