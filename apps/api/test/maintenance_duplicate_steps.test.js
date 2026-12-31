// TEMPORARY (duplicate workflow steps repair, docs/PROGRESS.md): the admin report route
// GET /api/admin/maintenance/duplicate-steps. Remove this file with modules/maintenance after the repair.
// Every role's access, no work data changed (only the audit entry is added), the same result as
// scripts/report-duplicate-steps.js, no contact or connection details, the rate limiter.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { ROLE_KEYS } from '@mmp/shared';

const { app } = await import('../src/server.js');
const { env } = await import('../src/config/env.js');
const { Person } = await import('../src/modules/people/model.js');
const { WorkItem } = await import('../src/modules/workItems/model.js');
const { ContentPiece } = await import('../src/modules/calendar/contentPiece.model.js');
const { Submission } = await import('../src/modules/submissions/model.js');
const { ActivityEvent } = await import('../src/modules/activity/model.js');
const { Notification } = await import('../src/modules/notifications/model.js');
const { reportLimiter, REPORT_LIMIT } = await import('../src/modules/maintenance/routes.js');
const { withoutContact } = await import('../src/modules/maintenance/duplicateStepsReport.js');
const { runReport } = await import('../scripts/report-duplicate-steps.js');

const TAG = 'MAINTDUP';
const DOMAIN = '@maint-dup-test.com';
const EMAIL = /@maint-dup-test\.com$/;
const URL = '/api/admin/maintenance/duplicate-steps';
const oid = () => new mongoose.Types.ObjectId();
const WORK_COLLECTIONS = ['workitems', 'contentpieces', 'calendarplans', 'submissions', 'submissioncomments', 'ratings', 'feedbackentries', 'revisionflags', 'mediaitems', 'helprequests', 'pauserequests', 'blockers', 'assignment_overrides', 'editorlocks', 'notifications'];

const P = {};
const ids = {};
const bearer = (p) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(p._id), role: p.role, email: p.email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
const withoutRunInfo = (r) => {
  const { generatedAt, access, ...rest } = JSON.parse(JSON.stringify(r));
  return rest;
};

/** Every document of the work collections, as JSON (to prove the route changes no work data). */
async function workSnapshot() {
  const db = mongoose.connection.db;
  const names = WORK_COLLECTIONS;
  const snap = {};
  for (const n of names) snap[n] = JSON.stringify(await db.collection(n).find({}).sort({ _id: 1 }).toArray());
  return snap;
}

async function cleanup() {
  const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
  const pieces = (await ContentPiece.find({ topic: new RegExp(`^${TAG}`) }).select('_id').lean()).map((p) => p._id);
  const steps = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((s) => s._id);
  await Submission.deleteMany({ workItemId: { $in: steps } });
  await Notification.deleteMany({ 'metadata.workItemId': { $in: steps } });
  await ActivityEvent.deleteMany({ $or: [{ entityId: { $in: [...pieces, ...steps, ...pieces.map(String), ...steps.map(String)] } }, { actorId: { $in: people } }] });
  await WorkItem.deleteMany({ _id: { $in: steps } });
  await ContentPiece.deleteMany({ _id: { $in: pieces } });
  await Person.deleteMany({ email: EMAIL });
}

describe('TEMPORARY admin route: duplicate steps report', () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    await cleanup();
    for (const role of ROLE_KEYS) {
      P[role] = await Person.create({ name: `${TAG} ${role}`, email: `${role}${DOMAIN}`, phone: '+91 98765 43210', role, status: 'active', jobRole: role === 'executive' ? 'All Rounder' : '' });
    }
    P.suspendedAdmin = await Person.create({ name: `${TAG} suspended admin`, email: `suspended${DOMAIN}`, role: 'admin', status: 'suspended' });

    // A doubled row (Full): two Script copies, one submitted; the rest once.
    const piece = await ContentPiece.create({ planId: oid(), topic: `${TAG} doubled row`, contentType: 'Reel', pipeline: 'reel_a', needsScript: true, needsShoot: true, postingDate: new Date(Date.now() + 9 * 864e5), status: 'In Progress', calendar: 'sm', rowStatus: 'approved', stagesGenerated: true });
    const base = { workType: 'Reel', calendar: 'sm', ownerId: P.executive._id, departmentId: oid(), contentPieceId: piece._id, deadline: new Date(Date.now() + 3 * 864e5) };
    const scriptA = await WorkItem.create({ ...base, title: `${TAG} Script`, stageKey: 'Script', stageOrder: 1, status: 'Pending', startedAt: new Date(), submittedAt: new Date() });
    const scriptB = await WorkItem.create({ ...base, title: `${TAG} Script`, stageKey: 'Script', stageOrder: 1, status: 'Not Started' });
    await WorkItem.create({ ...base, title: `${TAG} Shoot`, stageKey: 'Shoot', stageOrder: 2, status: 'Not Started', isLocked: true });
    await Submission.create({ workItemId: scriptA._id, contentPieceId: piece._id, stageKey: 'Script', version: 1, kind: 'link', status: 'submitted', submittedById: P.executive._id, submittedAt: new Date(), linkUrl: 'https://drive.google.com/file/d/maintdup' });
    // Activity metadata with contact details: the report must hide them.
    await ActivityEvent.create({ entityType: 'content_piece', entityId: piece._id, actorId: P.sm_manager._id, action: 'content_piece.updated', metadata: { note: `call ${P.sm_manager.email} or +91 98765 43210`, email: P.sm_manager.email, day: '2026-12-31' }, timestamp: new Date() });
    Object.assign(ids, { piece: String(piece._id), scriptA: String(scriptA._id), scriptB: String(scriptB._id) });
  }, 60000);
  afterAll(cleanup, 60000);

  it('access: admin 200; every other role, a suspended admin and no session are refused', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
    for (const role of ROLE_KEYS) {
      const res = await request(app).get(`${URL}?row=${TAG}`).set(bearer(P[role]));
      if (role === 'admin') {
        expect(res.status, role).toBe(200);
        expect(Array.isArray(res.body.data.duplicateStageRows), role).toBe(true);
      } else {
        expect(res.status, role).toBe(403);
        expect(res.body.data, role).toBeUndefined();
      }
    }
    const suspended = await request(app).get(URL).set(bearer(P.suspendedAdmin));
    expect([401, 403]).toContain(suspended.status);
    expect(suspended.body.data).toBeUndefined();
  }, 60000);

  it('finds the doubled row and shows both Script copies with their work', async () => {
    const res = await request(app).get(`${URL}?row=${TAG}`).set(bearer(P.admin));
    const row = res.body.data.duplicateStageRows.find((r) => r.rowId === ids.piece);
    expect(row.repeated).toEqual([expect.objectContaining({ stage: 'Script', copies: 2, copiesWithWork: 1 })]);
    expect(row.steps.find((s) => s.stepId === ids.scriptA)).toMatchObject({ hasWork: true, status: 'Pending', submissions: [expect.objectContaining({ files: 1 })] });
    expect(row.steps.find((s) => s.stepId === ids.scriptB)).toMatchObject({ hasWork: false, status: 'Not Started' });
    // Owner names come from the people collection (users), not "(unknown …)".
    expect(row.steps.every((s) => s.owner === `${TAG} executive`)).toBe(true);
    expect(res.body.data.rowHistory.map((h) => h.rowId)).toEqual([ids.piece]);
  }, 60000);

  it('changes no work data; the only write is one audit log entry', async () => {
    const before = await workSnapshot();
    const eventsBefore = await ActivityEvent.countDocuments({});
    const res = await request(app).get(URL).set(bearer(P.admin));
    expect(res.status).toBe(200);
    expect(await workSnapshot()).toEqual(before);
    expect(await ActivityEvent.countDocuments({})).toBe(eventsBefore + 1);
    const entry = await ActivityEvent.findOne({ action: 'maintenance.duplicate_steps_report', actorId: P.admin._id }).sort({ timestamp: -1 }).lean();
    expect(entry).toMatchObject({ entityType: 'maintenance', entityId: 'duplicate-steps' });
    expect(entry.metadata.rowsWithRepeatedSteps).toBe(res.body.data.duplicateStageRows.length);
    // Refused calls write nothing at all.
    const refusedBefore = await ActivityEvent.countDocuments({});
    await request(app).get(URL).set(bearer(P.creative_head));
    expect(await ActivityEvent.countDocuments({})).toBe(refusedBefore);
  }, 60000);

  it('gives the same result as scripts/report-duplicate-steps.js', async () => {
    const lines = [];
    const fromScript = await runReport({ argv: ['--row', TAG], uri: process.env.MONGODB_URI, log: (l) => lines.push(l) });
    const res = await request(app).get(`${URL}?row=${encodeURIComponent(TAG)}`).set(bearer(P.admin));
    expect(withoutRunInfo(res.body.data)).toEqual(withoutRunInfo(fromScript));
    expect(fromScript.access).toBe('local, no authentication');
    expect(res.body.data.access).toBe('app route (read only)');
    expect(lines[0]).toMatch(/^Database: marketing_portal_test \(local, no authentication\)\. Read only\./);
    expect(lines.join('\n')).toContain(`Row ${ids.piece}`);
  }, 60000);

  it('has no emails, phone numbers or connection details', async () => {
    const res = await request(app).get(`${URL}?row=${TAG}`).set(bearer(P.admin));
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    expect(text).not.toContain('98765');
    expect(text).not.toMatch(/mongodb(\+srv)?:\/\//);
    expect(text).not.toContain('127.0.0.1');
    const history = res.body.data.rowHistory.find((h) => h.rowId === ids.piece);
    expect(history.rowEvents[0].metadata).toEqual({ note: 'call <email hidden> or <phone hidden>', day: '2026-12-31' });
    // Dates, times and ids stay; contact keys are dropped; phone numbers in any layout are hidden.
    expect(withoutContact({ when: '2026-12-31 11:44:00.000Z', day: 'due 2026-12-31 11', id: '65a1b2c3d4e5f60718293a4b', phone: '1', n: 5 }))
      .toEqual({ when: '2026-12-31 11:44:00.000Z', day: 'due 2026-12-31 11', id: '65a1b2c3d4e5f60718293a4b', n: 5 });
    expect(withoutContact(['ring 9876543210', 'or +91-98765-43210', 'x 044 2345 6789'])).toEqual(['ring <phone hidden>', 'or <phone hidden>', 'x <phone hidden>']);
  }, 60000);

  it('is rate limited', async () => {
    const mini = express();
    mini.get('/x', reportLimiter({ enabled: true }), (_req, res) => res.json({ ok: true }));
    for (let i = 0; i < REPORT_LIMIT.max; i += 1) expect((await request(mini).get('/x')).status).toBe(200);
    const limited = await request(mini).get('/x');
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    // The real route has the limiter between the admin check and the report.
    const router = (await import('../src/modules/maintenance/routes.js')).default;
    const layer = router.stack.find((l) => l.route?.path === '/duplicate-steps');
    expect(layer.route.stack.length).toBe(4);
  });

  it('the route and the shared report contain no write calls; the read-only user check stays in the script', () => {
    const src = (f) => fs.readFileSync(path.resolve(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const WRITES = /\.(insert\w*|update\w*|replaceOne|delete\w*|remove\w*|save|create\w*|drop\w*|bulkWrite|findOneAnd\w*|rename)\s*\(/;
    // The GET report handler only (the repair routes live in the same file).
    const all = src('../src/modules/maintenance/routes.js');
    const route = all.slice(all.indexOf("router.get('/duplicate-steps',"), all.indexOf("router.get('/duplicate-steps/index-status'"));
    expect(route).toContain('buildDuplicateStepsReport(');
    const shared = src('../src/modules/maintenance/duplicateStepsReport.js');
    expect(shared).not.toMatch(WRITES);
    expect(route).not.toMatch(WRITES);
    expect((route.match(/audit\(/g) || []).length).toBe(1);
    expect(all).toMatch(/const audit = \(req, action, metadata\) => logActivity\(/);
    expect(all + shared).not.toMatch(/connectionStatus|allow-write-user/);
    expect(src('../scripts/report-duplicate-steps.js')).toMatch(/connectionStatus[\s\S]*allowWriteUser/);
  });
});
