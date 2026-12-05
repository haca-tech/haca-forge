// R6: the old report API was removed. Every old route answers 404 for everyone, the admin
// included; the reports engine, the Dashboard and the profile KPIs still answer. No data is
// deleted: the old report collections stay in the database, only the code went.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { PERMISSION_KEYS, ROLE_KEYS, ROLE_PERMISSIONS } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';

const EMAIL = /@r6-old-routes-test\.com$/;
const token = (p) => jwt.sign({ userId: String(p._id), role: p.role, email: p.email }, env.JWT_SECRET || 'test-secret', { expiresIn: '1h' });

describe('R6: old report routes are gone', () => {
  let admin;
  let lead;
  let worker;
  const as = (p) => ({ Authorization: `Bearer ${token(p)}` });

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
    await Person.deleteMany({ email: EMAIL });
    const make = (role, name) => Person.create({ name, email: `${name.toLowerCase().replace(/\s+/g, '.')}@r6-old-routes-test.com`, role, status: 'active' });
    admin = await make('admin', 'R6 Admin');
    lead = await make('creative_lead', 'R6 Lead');
    worker = await make('executive', 'R6 Worker');
  }, 60000);

  afterAll(async () => {
    await Person.deleteMany({ email: EMAIL });
  });

  const OLD = () => [
    '/api/reports/overview',
    '/api/reports/overdue',
    '/api/reports/production',
    '/api/reports/quality',
    '/api/reports/projects',
    `/api/reports/projects/${new mongoose.Types.ObjectId()}`,
    `/api/team/${worker._id}/performance`,
    `/api/team/${worker._id}/report`,
    `/api/people/${worker._id}/performance`,
    '/api/people/performance/team',
  ];

  it('every old report route answers 404, for the admin, a lead and the person themselves', async () => {
    const got = [];
    for (const who of [admin, lead, worker]) {
      for (const url of OLD()) {
        const res = await request(app).get(url).set(as(who));
        if (res.status !== 404) got.push(`${who.role} ${url} ${res.status}`);
      }
    }
    expect(got).toEqual([]);
  });

  it('the reports engine, the Dashboard and the profile KPIs still answer', async () => {
    expect((await request(app).get('/api/reports/v2').set(as(admin))).status).toBe(200);
    expect((await request(app).get('/api/reports/v2/export').set(as(admin))).status).toBe(200);
    expect((await request(app).get('/api/dashboard/overview').set(as(admin))).status).toBe(200);
    expect((await request(app).get(`/api/team/${worker._id}/kpis`).set(as(admin))).status).toBe(200);
    // The person's own report and KPIs.
    expect((await request(app).get(`/api/reports/v2?person=${worker._id}`).set(as(worker))).status).toBe(200);
    expect((await request(app).get(`/api/team/${worker._id}/kpis`).set(as(worker))).status).toBe(200);
  });

  it('report.configure is no longer a permission for any role', () => {
    expect(PERMISSION_KEYS).not.toContain('report.configure');
    for (const role of ROLE_KEYS) expect(ROLE_PERMISSIONS[role]).not.toContain('report.configure');
  });
});
