// TEMPORARY (duplicate workflow steps repair, docs/PROGRESS.md): Preview / Repair / Undo through the
// admin routes, the script, and the approval that unlocks the next stage (INVESTIGATE). Remove with
// modules/maintenance after the repair.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { ROLE_KEYS, stepStatusLabel } from '@mmp/shared';

const { app } = await import('../src/server.js');
const { env } = await import('../src/config/env.js');
const { Person } = await import('../src/modules/people/model.js');
const { WorkItem } = await import('../src/modules/workItems/model.js');
const { ContentPiece } = await import('../src/modules/calendar/contentPiece.model.js');
const { Submission, SubmissionComment, Rating } = await import('../src/modules/submissions/model.js');
const { MediaItem } = await import('../src/modules/media/model.js');
const { Notification } = await import('../src/modules/notifications/model.js');
const { ActivityEvent } = await import('../src/modules/activity/model.js');
const { unlockNextStage } = await import('../src/modules/workItems/transition.service.js');
const repair = await import('../src/modules/maintenance/duplicateStepsRepair.js');
const script = await import('../scripts/repair-duplicate-steps.js');

const TAG = 'MAINTREP';
const DOMAIN = '@maint-rep-test.com';
const BASE = '/api/admin/maintenance/duplicate-steps';
const { ObjectId } = mongoose.Types;
const P = {};
const made = { rows: [], steps: [] };
const bearer = (p) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(p._id), role: p.role, email: p.email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
const T0 = new Date('2026-12-30T06:57:12.000Z');
const at = (ms) => new Date(T0.getTime() + ms);

const WORKFLOWS = {
  full: { contentType: 'Reel', needsScript: true, needsShoot: true, stages: ['Script', 'Shoot', 'Edit', 'Post'] },
  shootEdit: { contentType: 'Reel', needsScript: false, needsShoot: true, stages: ['Shoot', 'Edit', 'Post'] },
  designOnly: { contentType: 'Static Post', needsContent: false, stages: ['Design', 'Post'] },
};

/**
 * A row as the bad approval left it: every stage twice (or `copies` per stage), created 1-20 ms apart,
 * the first stage unlocked, the rest locked. `edit(stage, copyIndex, doc)` changes a copy before insert.
 * Copies are inserted in the order given by `insertOrder` ('created' or 'reverse').
 */
async function makeRow(kind, { copies = {}, edit = () => {}, insertOrder = 'created' } = {}) {
  const wf = WORKFLOWS[kind];
  const piece = await ContentPiece.create({ planId: new ObjectId(), topic: `${TAG} ${kind} ${made.rows.length}`, contentType: wf.contentType, needsScript: wf.needsScript, needsShoot: wf.needsShoot, needsContent: wf.needsContent, pipeline: 'reel_a', postingDate: at(3 * 864e5), status: 'In Progress', calendar: 'sm', rowStatus: 'approved', stagesGenerated: true });
  made.rows.push(piece._id);
  const docs = [];
  let ms = 0;
  wf.stages.forEach((stage, i) => {
    const n = copies[stage] ?? 2;
    for (let c = 0; c < n; c += 1) {
      ms += 7;
      const doc = { _id: new ObjectId(), title: `${TAG} ${stage}`, workType: wf.contentType, stageKey: stage, stageOrder: i + 1, status: 'Not Started', isLocked: i > 0, isSkipped: false, unlockedAt: i === 0 ? at(0) : null, startedAt: null, calendar: 'sm', ownerId: P.executive._id, departmentId: new ObjectId(), contentPieceId: piece._id, deadline: at(2 * 864e5), createdAt: at(ms), updatedAt: at(ms), rounds: [], intervals: [] };
      edit(stage, c, doc);
      docs.push(doc);
    }
  });
  const ordered = insertOrder === 'reverse' ? [...docs].reverse() : docs;
  for (const d of ordered) await WorkItem.collection.insertOne(d);
  made.steps.push(...docs.map((d) => d._id));
  const byStage = (stage) => docs.filter((d) => d.stageKey === stage);
  return { rowId: String(piece._id), piece, docs, byStage };
}

const stepsOf = (rowId) => WorkItem.find({ contentPieceId: new ObjectId(rowId) }).sort({ stageOrder: 1 }).lean();
const view = (steps) => steps.map((s) => `${s.stageKey}:${s.status}:${s.isLocked ? 'locked' : 'open'}`);
const progress = (steps) => `${steps.filter((s) => !s.isSkipped && ['Approved', 'Published'].includes(s.status)).length} of ${steps.filter((s) => !s.isSkipped).length}`;

const post = (url, body, as = P.admin) => request(app).post(url).set(bearer(as)).send(body);
async function previewOf(rowIds, expected) {
  const res = await post(`${BASE}/preview`, { rowIds, expected });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
}
async function repairOf(rowIds, preview) {
  const fingerprints = Object.fromEntries(preview.rows.filter((r) => r.fingerprint).map((r) => [r.rowId, r.fingerprint]));
  const res = await post(`${BASE}/repair`, { rowIds, fingerprints });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
}

async function cleanup() {
  const pieces = (await ContentPiece.find({ topic: new RegExp(`^${TAG}`) }).select('_id').lean()).map((p) => p._id);
  const steps = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((s) => s._id);
  const all = [...steps, ...made.steps];
  await Submission.deleteMany({ workItemId: { $in: all } });
  await SubmissionComment.deleteMany({ workItemId: { $in: all } });
  await Rating.deleteMany({ workItemId: { $in: all } });
  await MediaItem.deleteMany({ stageItemId: { $in: all } });
  await Notification.deleteMany({ $or: [{ 'metadata.workItemId': { $in: all } }, { link: { $in: all.map((id) => `/my-work?id=${id}`) } }, { recipient: { $in: Object.values(P).map((p) => p._id) } }] });
  const db = mongoose.connection.db;
  await db.collection('editorlocks').deleteMany({ workItemId: { $in: all } });
  await db.collection('pauserequests').deleteMany({ $or: [{ workItemId: { $in: all } }, { urgentStepId: { $in: all } }] });
  await db.collection(repair.BACKUP_COLLECTION).deleteMany({ rows: { $in: pieces.map(String) } });
  await ActivityEvent.deleteMany({ actorId: { $in: Object.values(P).map((p) => p._id) } });
  await WorkItem.deleteMany({ _id: { $in: all } });
  await ContentPiece.deleteMany({ _id: { $in: pieces } });
  await Person.deleteMany({ email: new RegExp(`${DOMAIN.replace('.', '\\.')}$`) });
}

describe('TEMPORARY duplicate steps repair', () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    await cleanup();
    for (const role of ROLE_KEYS) P[role] = await Person.create({ name: `${TAG} ${role}`, email: `${role}${DOMAIN}`, role, status: 'active', jobRole: role === 'executive' ? 'All Rounder' : '' });
  }, 60000);
  afterAll(cleanup, 60000);
  afterEach(() => { repair.repairHooks.beforeRow = null; });

  it('INVESTIGATE: approving one Script of a doubled row unlocks exactly one Shoot (the first the database returns), not both and not none', async () => {
    for (const insertOrder of ['created', 'reverse']) {
      const r = await makeRow('full', { insertOrder });
      const [scriptA] = r.byStage('Script');
      await WorkItem.updateOne({ _id: scriptA._id }, { $set: { status: 'Approved', approvedAt: new Date() } });
      const unlocked = await unlockNextStage(await WorkItem.findById(scriptA._id));
      const shoots = await WorkItem.find({ contentPieceId: r.piece._id, stageKey: 'Shoot' }).lean();
      expect(shoots.filter((s) => !s.isLocked)).toHaveLength(1);
      expect(String(unlocked._id)).toBe(String(shoots.find((s) => !s.isLocked)._id));
      // One "Stage Unlocked" notice, for that copy only.
      const notes = await Notification.find({ type: 'stage_unlocked', link: { $in: shoots.map((s) => `/my-work?id=${s._id}`) } }).lean();
      expect(notes.map((n) => n.link)).toEqual([`/my-work?id=${unlocked._id}`]);
      // Whichever copy it was, after the repair one Shoot is left, unlocked, with that notice.
      const pv = await previewOf([r.rowId]);
      const res = await repairOf([r.rowId], pv);
      expect(res.results[0].outcome).toBe('repaired');
      const after = await stepsOf(r.rowId);
      expect(view(after)).toEqual(['Script:Approved:open', 'Shoot:Not Started:open', 'Edit:Not Started:locked', 'Post:Not Started:locked']);
      const keptShoot = after.find((s) => s.stageKey === 'Shoot');
      expect(String(keptShoot._id)).toBe(String(r.byStage('Shoot')[0]._id)); // the earlier copy
      expect(await Notification.countDocuments({ type: 'stage_unlocked', link: `/my-work?id=${keptShoot._id}` })).toBe(1);
      expect(res.stillPointingAtRemoved).toEqual([]);
    }
  }, 60000);

  it('the unlock of a removed copy is carried to the kept one (same unlock time), with its notice', async () => {
    const r = await makeRow('full', {
      edit: (stage, c, d) => {
        if (stage === 'Script' && c === 0) Object.assign(d, { status: 'Approved', startedAt: at(1000), submittedAt: at(2000), approvedAt: at(3000) });
        if (stage === 'Shoot' && c === 1) Object.assign(d, { isLocked: false, unlockedAt: at(3001) });
      },
    });
    const [shootA, shootB] = r.byStage('Shoot');
    await Notification.create({ recipient: P.executive._id, type: 'stage_unlocked', title: 'Stage Unlocked', message: 'x', link: `/my-work?id=${shootB._id}` });
    const pv = await previewOf([r.rowId]);
    expect(pv.rows[0].keep.map((s) => s.stepId)).toContain(String(shootA._id));
    expect(pv.rows[0].remove.map((s) => s.stepId)).toContain(String(shootB._id));
    await repairOf([r.rowId], pv);
    const kept = await WorkItem.findById(shootA._id).lean();
    expect(kept).toMatchObject({ isLocked: false, unlockedAt: at(3001) });
    expect(await Notification.countDocuments({ link: `/my-work?id=${shootA._id}` })).toBe(1);
    expect(await Notification.countDocuments({ link: `/my-work?id=${shootB._id}` })).toBe(0);
    expect(progress(await stepsOf(r.rowId))).toBe('1 of 4');
  });

  it('row 30 (Shoot + Edit): Shoot in progress keeps its start time; Edit and Post locked; 0 of 3', async () => {
    const started = at(36e5);
    // The copy with work is the LATER one: it is still the one kept.
    const r = await makeRow('shootEdit', { edit: (stage, c, d) => { if (stage === 'Shoot' && c === 1) Object.assign(d, { status: 'In Progress', startedAt: started }); } });
    const [, shootWorked] = r.byStage('Shoot');
    const pv = await previewOf([r.rowId]);
    expect(pv.rows[0]).toMatchObject({ topic: expect.stringContaining(TAG), outcome: 'repair', differentFromReport: false });
    expect(pv.rows[0].keep.find((s) => s.stage === 'Shoot')).toMatchObject({ stepId: String(shootWorked._id), status: 'In Progress', owner: `${TAG} executive` });
    await repairOf([r.rowId], pv);
    const after = await stepsOf(r.rowId);
    expect(view(after)).toEqual(['Shoot:In Progress:open', 'Edit:Not Started:locked', 'Post:Not Started:locked']);
    const shoot = after[0];
    expect(String(shoot._id)).toBe(String(shootWorked._id));
    expect(shoot.startedAt).toEqual(started);
    expect(String(shoot.ownerId)).toBe(String(P.executive._id));
    expect(progress(after)).toBe('0 of 3');
  });

  it('row 6 as it is now (Script submitted): Script waiting for approval, the rest locked, 0 of 4', async () => {
    const r = await makeRow('full', { edit: (stage, c, d) => { if (stage === 'Script' && c === 0) Object.assign(d, { status: 'Pending', startedAt: at(1000), submittedAt: at(5000) }); } });
    const [scriptA] = r.byStage('Script');
    await Submission.create({ workItemId: scriptA._id, contentPieceId: r.piece._id, stageKey: 'Script', version: 1, kind: 'link', status: 'submitted', submittedById: P.executive._id, submittedAt: at(5000), linkUrl: 'https://docs.google.com/document/d/maintrep' });
    const pv = await previewOf([r.rowId]);
    await repairOf([r.rowId], pv);
    const after = await stepsOf(r.rowId);
    expect(view(after)).toEqual(['Script:Pending:open', 'Shoot:Not Started:locked', 'Edit:Not Started:locked', 'Post:Not Started:locked']);
    expect(String(after[0]._id)).toBe(String(scriptA._id));
    expect(await Submission.countDocuments({ workItemId: scriptA._id })).toBe(1);
    expect(progress(after)).toBe('0 of 4');
  });

  it('row 6 after the Script is approved (app approval unlocks one Shoot): Script approved, one Shoot unlocked, 1 of 4', async () => {
    const r = await makeRow('full', { edit: (stage, c, d) => { if (stage === 'Script' && c === 0) Object.assign(d, { status: 'Pending', startedAt: at(1000), submittedAt: at(5000) }); } });
    const [scriptA] = r.byStage('Script');
    await WorkItem.updateOne({ _id: scriptA._id }, { $set: { status: 'Approved', approvedAt: at(9000) } });
    await unlockNextStage(await WorkItem.findById(scriptA._id));
    const pv = await previewOf([r.rowId]);
    await repairOf([r.rowId], pv);
    const after = await stepsOf(r.rowId);
    expect(view(after)).toEqual(['Script:Approved:open', 'Shoot:Not Started:open', 'Edit:Not Started:locked', 'Post:Not Started:locked']);
    expect(progress(after)).toBe('1 of 4');
    expect(await Notification.countDocuments({ type: 'stage_unlocked', link: { $regex: r.byStage('Shoot').map((s) => String(s._id)).join('|') } })).toBe(1);
  });

  it('both copies have work: nothing in the row changes and it is listed', async () => {
    const r = await makeRow('full', { edit: (stage, c, d) => { if (stage === 'Script') Object.assign(d, { status: 'In Progress', startedAt: at(1000 + c) }); } });
    const before = await stepsOf(r.rowId);
    const pv = await previewOf([r.rowId]);
    expect(pv.rows[0]).toMatchObject({ outcome: 'more_than_one_copy_has_work', conflicts: [expect.objectContaining({ stage: 'Script' })], remove: [] });
    const res = await repairOf([r.rowId], pv);
    expect(res.results[0].outcome).toBe('more_than_one_copy_has_work');
    expect(res.backupId).toBeNull();
    expect(await stepsOf(r.rowId)).toEqual(before);
  });

  it('only some stages repeated: only those copies go', async () => {
    const r = await makeRow('designOnly', { copies: { Design: 2, Post: 1 } });
    const pv = await previewOf([r.rowId]);
    expect(pv.rows[0].remove.map((s) => s.stage)).toEqual(['Design']);
    await repairOf([r.rowId], pv);
    expect(view(await stepsOf(r.rowId))).toEqual(['Design:Not Started:open', 'Post:Not Started:locked']);
  });

  it('work started during the repair (after Preview, or while the row is claimed): the row is skipped, nothing removed', async () => {
    const a = await makeRow('shootEdit');
    const pvA = await previewOf([a.rowId]);
    await WorkItem.updateOne({ _id: a.byStage('Shoot')[1]._id }, { $set: { status: 'In Progress', startedAt: new Date(), updatedAt: new Date() } });
    const resA = await repairOf([a.rowId], pvA);
    expect(resA.results[0].outcome).toBe('skipped_changed');
    expect(await WorkItem.countDocuments({ contentPieceId: a.piece._id })).toBe(6);

    const b = await makeRow('shootEdit');
    const pvB = await previewOf([b.rowId]);
    repair.repairHooks.beforeRow = async () => {
      await WorkItem.updateOne({ _id: b.byStage('Edit')[1]._id }, { $set: { status: 'In Progress', startedAt: new Date(), updatedAt: new Date() } });
    };
    const resB = await repairOf([b.rowId], pvB);
    expect(resB.results[0].outcome).toBe('skipped_changed');
    expect(await WorkItem.countDocuments({ contentPieceId: b.piece._id })).toBe(6);
    // The claim was released.
    expect((await ContentPiece.findById(b.piece._id).lean()).stageRepairClaimedAt).toBeNull();
  });

  it('a row another action is creating steps for is skipped (the app claim)', async () => {
    const r = await makeRow('designOnly');
    const pv = await previewOf([r.rowId]);
    await ContentPiece.updateOne({ _id: r.piece._id }, { $set: { stageRepairClaimedAt: new Date() } });
    const res = await repairOf([r.rowId], pv);
    expect(res.results[0].outcome).toBe('skipped_busy');
    expect(await WorkItem.countDocuments({ contentPieceId: r.piece._id })).toBe(4);
    await ContentPiece.updateOne({ _id: r.piece._id }, { $set: { stageRepairClaimedAt: null } });
  });

  it('point 4: a worker started the copy the report said to remove: Preview keeps the started copy and marks the row different from report', async () => {
    const r = await makeRow('shootEdit');
    const [shootA, shootB] = r.byStage('Shoot');
    const expected = { fromReport: '2026-12-31T10:08:34.065Z', items: [{ rowId: r.rowId, keep: r.docs.filter((d, i) => i % 2 === 0).map((d) => ({ stage: d.stageKey, stepId: String(d._id) })), remove: r.docs.filter((d, i) => i % 2 === 1).map((d) => ({ stage: d.stageKey, stepId: String(d._id) })) }] };
    const same = await previewOf([r.rowId], expected);
    expect(same.rows[0]).toMatchObject({ differentFromReport: false, report: { compared: true, matches: true } });

    await WorkItem.updateOne({ _id: shootB._id }, { $set: { status: 'In Progress', startedAt: new Date(), updatedAt: new Date() } });
    const pv = await previewOf([r.rowId], expected);
    expect(pv.rows[0].keep.find((s) => s.stage === 'Shoot').stepId).toBe(String(shootB._id));
    expect(pv.rows[0].remove.find((s) => s.stage === 'Shoot').stepId).toBe(String(shootA._id));
    expect(pv.rows[0].differentFromReport).toBe(true);
    expect(pv.rows[0].report.differences.join(' ')).toMatch(/was to be kept; it is now removed/);
    expect(pv.summary.differentFromReport).toBe(1);
    await repairOf([r.rowId], pv);
    expect((await stepsOf(r.rowId)).map((s) => String(s._id))).toContain(String(shootB._id));
  });

  it('point 2: notices, locks and pause links that pointed at a removed copy now point at the kept one; duplicates removed; nothing left pointing at it', async () => {
    const r = await makeRow('designOnly', { edit: (stage, c, d) => { if (stage === 'Design' && c === 0) Object.assign(d, { status: 'In Progress', startedAt: at(500) }); } });
    const [designA, designB] = r.byStage('Design');
    const db = mongoose.connection.db;
    // Same notice for both copies (the bad approval sent two): the removed copy's one goes.
    await Notification.create({ recipient: P.executive._id, type: 'step_assigned', title: 'Assigned', message: 'x', link: `/my-work?id=${designA._id}`, metadata: { workItemId: designA._id } });
    await Notification.create({ recipient: P.executive._id, type: 'step_assigned', title: 'Assigned', message: 'x', link: `/my-work?id=${designB._id}`, metadata: { workItemId: designB._id } });
    // A notice only the removed copy has: pointed at the kept one.
    const other = await Notification.create({ recipient: P.sm_manager._id, type: 'deadline_soon', title: 'Due', message: 'x', link: `/my-work?id=${designB._id}`, metadata: { workItemId: String(designB._id) } });
    await db.collection('editorlocks').insertOne({ workItemId: designB._id, holderId: P.executive._id, createdAt: new Date() });
    const urgent = await db.collection('pauserequests').insertOne({ workItemId: new ObjectId(), urgentStepId: designB._id, status: 'decided' });
    const paused = new ObjectId();
    await WorkItem.collection.insertOne({ _id: paused, title: `${TAG} paused`, stageKey: null, contentPieceId: null, status: 'In Progress', pausedBy: [designB._id], createdAt: new Date(), updatedAt: new Date() });
    made.steps.push(paused);

    const pv = await previewOf([r.rowId]);
    const res = await repairOf([r.rowId], pv);
    expect(res.stillPointingAtRemoved).toEqual([]);
    expect(await Notification.countDocuments({ type: 'step_assigned', 'metadata.workItemId': designA._id })).toBe(1);
    expect(await Notification.findById(other._id).lean()).toMatchObject({ link: `/my-work?id=${designA._id}`, metadata: { workItemId: designA._id } });
    expect(await db.collection('editorlocks').countDocuments({ workItemId: designB._id })).toBe(0);
    expect((await db.collection('pauserequests').findOne({ _id: urgent.insertedId })).urgentStepId).toEqual(designA._id);
    expect((await WorkItem.findById(paused).lean()).pausedBy).toEqual([designA._id]);
    await db.collection('pauserequests').deleteOne({ _id: urgent.insertedId });
  });

  it('undo (restore) puts everything back, with a dry run first; a second undo changes nothing', async () => {
    const r = await makeRow('full');
    await Notification.create({ recipient: P.executive._id, type: 'stage_unlocked', title: 'x', message: 'x', link: `/my-work?id=${r.byStage('Script')[1]._id}` });
    const before = (await stepsOf(r.rowId)).map((s) => String(s._id)).sort();
    const pv = await previewOf([r.rowId]);
    const res = await repairOf([r.rowId], pv);
    expect(res.backupId).toBeTruthy();
    const backup = await request(app).get(`${BASE}/backups/${res.backupId}`).set(bearer(P.admin));
    expect(backup.status).toBe(200);
    expect(JSON.parse(backup.text).data.rows).toEqual([r.rowId]);

    const dry = await post(`${BASE}/backups/${res.backupId}/restore`, {});
    expect(dry.body.data).toMatchObject({ confirm: false, restored: 5 });
    expect(await WorkItem.countDocuments({ contentPieceId: r.piece._id })).toBe(4);
    const undo = await post(`${BASE}/backups/${res.backupId}/restore`, { confirm: true });
    expect(undo.body.data).toMatchObject({ restored: 5, conflicts: [] });
    expect((await stepsOf(r.rowId)).map((s) => String(s._id)).sort()).toEqual(before);
    expect(await Notification.countDocuments({ link: `/my-work?id=${r.byStage('Script')[1]._id}` })).toBe(1);
    const again = await post(`${BASE}/backups/${res.backupId}/restore`, { confirm: true });
    expect(again.body.data.restored).toBe(0);
  });

  it('a second run changes nothing', async () => {
    const r = await makeRow('shootEdit');
    await repairOf([r.rowId], await previewOf([r.rowId]));
    const after = await stepsOf(r.rowId);
    const pv = await previewOf([r.rowId]);
    expect(pv.rows[0].outcome).toBe('nothing_to_repair');
    const res = await repairOf([r.rowId], pv);
    expect(res).toMatchObject({ backupId: null, summary: { repaired: 0, stepsRemoved: 0 } });
    expect(await stepsOf(r.rowId)).toEqual(after);
  });

  it('limits: at most 25 rows, named rows only, Preview first; every other role 403; each call audit-logged', async () => {
    const ids = Array.from({ length: 26 }, () => String(new ObjectId()));
    expect((await post(`${BASE}/preview`, { rowIds: ids })).status).toBe(400);
    expect((await post(`${BASE}/repair`, { rowIds: ids, fingerprints: {} })).status).toBe(400);
    expect((await post(`${BASE}/preview`, {})).status).toBe(400);
    expect((await post(`${BASE}/preview`, { rowIds: ['all'] })).status).toBe(400);
    const r = await makeRow('designOnly');
    const notPreviewed = await post(`${BASE}/repair`, { rowIds: [r.rowId], fingerprints: {} });
    expect(notPreviewed.body.data.results[0]).toMatchObject({ outcome: 'skipped_changed', note: 'Not previewed. Preview it first.' });
    expect(await WorkItem.countDocuments({ contentPieceId: r.piece._id })).toBe(4);
    for (const role of ROLE_KEYS.filter((x) => x !== 'admin')) {
      for (const [m, url] of [['post', `${BASE}/preview`], ['post', `${BASE}/repair`], ['get', `${BASE}/backups/${new ObjectId()}`], ['post', `${BASE}/backups/${new ObjectId()}/restore`]]) {
        const res = await request(app)[m](url).set(bearer(P[role])).send({ rowIds: [r.rowId], fingerprints: {}, confirm: true });
        expect(res.status, `${role} ${url}`).toBe(403);
      }
    }
    expect((await request(app).post(`${BASE}/preview`).send({ rowIds: [r.rowId] })).status).toBe(401);
    expect(await ActivityEvent.countDocuments({ actorId: P.admin._id, action: { $in: ['maintenance.duplicate_steps_preview', 'maintenance.duplicate_steps_repair', 'maintenance.duplicate_steps_restore', 'maintenance.duplicate_steps_backup_download'] } })).toBeGreaterThan(10);
  }, 60000);

  it('the script: preview, repair with a backup file outside the repo, and --restore', async () => {
    const r = await makeRow('shootEdit');
    const uri = process.env.MONGODB_URI;
    const dbName = mongoose.connection.db.databaseName;
    const lines = [];
    const log = (l) => lines.push(l);
    expect(() => script.checkRepairTarget(uri, { dbName })).toThrow(/test database/);
    expect(() => script.parseRepairArgs([`--rows=${Array.from({ length: 26 }, () => String(new ObjectId())).join(',')}`])).toThrow(/At most 25/);
    expect(() => script.backupPathFor({ backup: path.resolve('backup.json') }, dbName)).toThrow(/outside the repository/);
    const dry = await script.run({ argv: [`--db-name=${dbName}`, `--rows=${r.rowId}`, '--allow-test-db'], uri, log });
    expect(dry.preview.summary).toMatchObject({ toRepair: 1, remove: 3 });
    expect(lines[0]).toBe(`Database: ${dbName}`);
    expect(await WorkItem.countDocuments({ contentPieceId: r.piece._id })).toBe(6);
    const file = path.join(os.tmpdir(), `maintrep-${Date.now()}.json`);
    try {
      const done = await script.run({ argv: [`--db-name=${dbName}`, `--rows=${r.rowId}`, '--allow-test-db', '--confirm', `--backup=${file}`], uri, log });
      expect(done.result.summary).toMatchObject({ repaired: 1, stepsRemoved: 3 });
      expect(await WorkItem.countDocuments({ contentPieceId: r.piece._id })).toBe(3);
      const undo = await script.run({ argv: [`--db-name=${dbName}`, `--restore=${file}`, '--allow-test-db', '--confirm'], uri, log });
      expect(undo.restore.restored).toBe(3);
      expect(await WorkItem.countDocuments({ contentPieceId: r.piece._id })).toBe(6);
    } finally {
      fs.rmSync(file, { force: true });
    }
  }, 60000);
  it('check 1: Undo skips a row changed after the repair (status, submission, file, comment, rating, owner, dates, unlock), changes nothing in it and says why; an unchanged row in the same repair is restored', async () => {
    const kept = (r, stage) => r.byStage(stage)[0]._id;
    const CHANGES = {
      status: async (r) => WorkItem.updateOne({ _id: kept(r, 'Shoot') }, { $set: { status: 'In Progress', startedAt: new Date(), updatedAt: new Date() } }),
      submission: async (r) => Submission.create({ workItemId: kept(r, 'Shoot'), contentPieceId: r.piece._id, stageKey: 'Shoot', version: 1, kind: 'link', status: 'submitted', submittedById: P.executive._id, submittedAt: new Date(), linkUrl: 'https://drive.google.com/file/d/undo' }),
      file: async (r) => MediaItem.create({ stageItemId: kept(r, 'Shoot'), url: 'https://drive.google.com/file/d/undoclip', title: `${TAG} clip`, type: 'video', uploadedById: P.executive._id }),
      comment: async (r) => SubmissionComment.create({ submissionId: new ObjectId(), workItemId: kept(r, 'Shoot'), authorId: P.admin._id, text: 'Note', anchor: null, parentId: null }),
      rating: async (r) => Rating.create({ workItemId: kept(r, 'Shoot'), workerId: P.executive._id, raterId: P.admin._id, score: 4, feedback: 'ok', stageKey: 'Shoot', submissionId: new ObjectId() }),
      owner: async (r) => WorkItem.collection.updateOne({ _id: kept(r, 'Edit') }, { $set: { ownerId: P.sm_manager._id } }),
      dates: async (r) => WorkItem.collection.updateOne({ _id: kept(r, 'Post') }, { $set: { deadline: at(9 * 864e5) } }),
      unlock: async (r) => WorkItem.collection.updateOne({ _id: kept(r, 'Edit') }, { $set: { isLocked: false, unlockedAt: new Date() } }),
    };
    for (const [what, change] of Object.entries(CHANGES)) {
      const changed = await makeRow('shootEdit');
      const untouched = await makeRow('shootEdit');
      const ids = [changed.rowId, untouched.rowId];
      const res = await repairOf(ids, await previewOf(ids));
      expect(res.summary.repaired, what).toBe(2);
      await change(changed);
      const changedBefore = await stepsOf(changed.rowId);

      const dry = (await post(`${BASE}/backups/${res.backupId}/restore`, {})).body.data;
      expect(dry.rows.find((r) => r.rowId === changed.rowId).outcome, what).toBe('skipped_changed');
      const undo = (await post(`${BASE}/backups/${res.backupId}/restore`, { confirm: true })).body.data;
      const skipped = undo.rows.find((r) => r.rowId === changed.rowId);
      expect(skipped, what).toMatchObject({ outcome: 'skipped_changed', restored: 0, topic: expect.stringContaining(TAG) });
      expect(skipped.reasons.join(' '), what).toMatch(/changed/);
      // Nothing in the changed row was touched: the removed copies stay removed, the kept steps as they are.
      expect(await stepsOf(changed.rowId), what).toEqual(changedBefore);
      // The other row of the same repair is restored.
      expect(undo.rows.find((r) => r.rowId === untouched.rowId), what).toMatchObject({ outcome: 'restored', restored: 3 });
      expect(await WorkItem.countDocuments({ contentPieceId: untouched.piece._id }), what).toBe(6);
    }
  }, 120000);

  it('check 1: the reasons name what changed', async () => {
    const r = await makeRow('shootEdit');
    const res = await repairOf([r.rowId], await previewOf([r.rowId]));
    await WorkItem.collection.updateOne({ _id: r.byStage('Edit')[0]._id }, { $set: { ownerId: P.sm_manager._id, isLocked: false } });
    const undo = (await post(`${BASE}/backups/${res.backupId}/restore`, { confirm: true })).body.data;
    expect(undo.rows[0].reasons).toEqual(['The Edit step changed (ownerId, isLocked).']);
    expect(undo.conflicts).toHaveLength(1);
  });

  it('check 2: the Admissions Script ("Feedback" with a submitted version = Waiting for approval) keeps its status, submission and calendar', async () => {
    const r = await makeRow('full', { edit: (stage, c, d) => { if (stage === 'Script' && c === 0) Object.assign(d, { status: 'Feedback', startedAt: at(1000), submittedAt: at(5000), rounds: [{ round: 1, submittedAt: at(5000) }] }); } });
    const [scriptA, scriptB] = r.byStage('Script');
    const sub = await Submission.create({ workItemId: scriptA._id, contentPieceId: r.piece._id, stageKey: 'Script', version: 1, kind: 'link', status: 'submitted', submittedById: P.executive._id, submittedAt: at(5000), linkUrl: 'https://docs.google.com/document/d/admissions' });
    const subBefore = await Submission.findById(sub._id).lean();
    const stepBefore = await WorkItem.findById(scriptA._id).lean();
    expect(stepStatusLabel({ status: stepBefore.status, latestSubmissionStatus: subBefore.status, isLocked: stepBefore.isLocked })).toBe('Waiting for approval');

    const pv = await previewOf([r.rowId]);
    expect(pv.rows[0].keep.find((s) => s.stage === 'Script')).toMatchObject({ stepId: String(scriptA._id), status: 'Feedback' });
    expect(pv.rows[0].changes.filter((c) => c.stepId === String(scriptA._id))).toEqual([]);
    await repairOf([r.rowId], pv);

    const stepAfter = await WorkItem.findById(scriptA._id).lean();
    expect(stepAfter).toEqual(stepBefore); // status, dates, rounds, owner, calendar: untouched
    expect(await Submission.findById(sub._id).lean()).toEqual(subBefore); // the version and its (empty) reviewer
    expect(subBefore.reviewedById ?? null).toBeNull();
    expect(stepStatusLabel({ status: stepAfter.status, latestSubmissionStatus: 'submitted', isLocked: stepAfter.isLocked })).toBe('Waiting for approval');
    expect(await WorkItem.exists({ _id: scriptB._id })).toBeNull();
    expect(progress(await stepsOf(r.rowId))).toBe('0 of 4');
  });
});
