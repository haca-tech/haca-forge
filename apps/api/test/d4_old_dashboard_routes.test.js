// D4: the old dashboard API was removed. Every old /api/dashboard route answers 404 for everyone,
// the admin included; Dashboard v2 (/api/dashboard/v2, /list, /me) answers as before. No data is
// deleted: only the code went.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';

const EMAIL = /@d4-old-dashboard-test\.com$/;
const token = (p) => jwt.sign({ userId: String(p._id), role: p.role, email: p.email }, env.JWT_SECRET || 'test-secret', { expiresIn: '1h' });

describe('D4: old dashboard routes are gone', () => {
  let admin;
  let lead;
  let viewer;
  let sm;
  let worker;
  const as = (p) => ({ Authorization: `Bearer ${token(p)}` });

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
    await Person.deleteMany({ email: EMAIL });
    const make = (role, name) => Person.create({ name, email: `${name.toLowerCase().replace(/\s+/g, '.')}@d4-old-dashboard-test.com`, role, status: 'active' });
    admin = await make('admin', 'D4 Admin');
    lead = await make('creative_lead', 'D4 Lead');
    viewer = await make('viewer', 'D4 Viewer');
    sm = await make('sm_manager', 'D4 SM');
    worker = await make('executive', 'D4 Worker');
  }, 60000);

  afterAll(async () => {
    await Person.deleteMany({ email: EMAIL });
  });

  const OLD = ['/api/dashboard', '/api/dashboard/overview', '/api/dashboard/summary', '/api/dashboard/creative_lead', '/api/dashboard/admin', '/api/dashboard/overview?month=2026-12'];

  it('every old dashboard route answers 404, for every role', async () => {
    const got = [];
    for (const who of [admin, lead, viewer, sm, worker]) {
      for (const url of OLD) {
        const res = await request(app).get(url).set(as(who));
        if (res.status !== 404) got.push(`${who.role} ${url} ${res.status}`);
      }
    }
    expect(got).toEqual([]);
  });

  it('Dashboard v2, its lists and /me answer as before', async () => {
    for (const who of [admin, lead, viewer, sm]) {
      const res = await request(app).get('/api/dashboard/v2').set(as(who));
      expect(res.status, `${who.role} /v2`).toBe(200);
      expect(Object.keys(res.body.data).sort()).toEqual(['atLimit', 'attention', 'board', 'calendar', 'carriedOver', 'comingUp', 'currentMonth', 'generatedAt', 'justCompleted', 'month', 'planned', 'plannedWork', 'rightNow', 'today']);
    }
    for (const key of ['due_today', 'overdue_now', 'waiting_approval', 'blocked_or_paused', 'posting_today']) {
      const res = await request(app).get(`/api/dashboard/v2/list?key=${key}`).set(as(lead));
      expect(res.status, key).toBe(200);
      expect(res.body.data.key).toBe(key);
    }
    for (const who of [sm, worker, admin]) {
      const res = await request(app).get('/api/dashboard/v2/me').set(as(who));
      expect(res.status, `${who.role} /me`).toBe(200);
      expect(res.body.data.myDay).toBeDefined();
    }
    // Unchanged access: the Executive still has no leadership dashboard, and a lead no /me.
    expect((await request(app).get('/api/dashboard/v2').set(as(worker))).status).toBe(404);
    expect((await request(app).get('/api/dashboard/v2/me').set(as(lead))).status).toBe(404);
  });
});
