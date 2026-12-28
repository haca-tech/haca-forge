import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import mongoose from 'mongoose';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';

describe('Security Probe: Marketing Head executing worker actions on tasks owned by others', () => {
  let headUser, writerUser, workItem;
  let headToken;

  beforeAll(async () => {
    await connectDB();

    headUser = await Person.create({
      name: 'Probe Marketing Head',
      email: 'probe.head@test.com',
      role: 'creative_lead',
      status: 'active',
    });

    writerUser = await Person.create({
      name: 'Probe Writer',
      email: 'probe.writer@test.com',
      role: 'executive',
      status: 'active',
    });

    // Fixed placeholder ids, so the test never depends on rows other suites leave behind (or clear).
    const dept = { _id: new mongoose.Types.ObjectId('5ec0000000000000000000d1') };
    const prof = { _id: new mongoose.Types.ObjectId('5ec0000000000000000000f1') };

    workItem = await WorkItem.create({
      title: 'Security Probe Work',
      workType: 'Copy',
      ownerId: writerUser._id,
      status: 'In Progress',
      stageKey: 'Content',
      isLocked: false,
      deadline: new Date(Date.now() + 86400000),
      departmentId: dept._id,
      profileId: prof._id,
    });

    headToken = jwt.sign(
      { userId: headUser._id.toString(), email: headUser.email, role: headUser.role },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );
  });

  afterAll(async () => {
    if (workItem?._id) await WorkItem.findByIdAndDelete(workItem._id);
    if (headUser?._id) await Person.findByIdAndDelete(headUser._id);
    if (writerUser?._id) await Person.findByIdAndDelete(writerUser._id);
  });

  it('probes whether Marketing Head can submit a task owned by someone else', async () => {
    const res = await request(app)
      .post(`/api/work/${workItem._id}/transition`)
      .set('Authorization', `Bearer ${headToken}`)
      .send({ toStatus: 'Pending', deliverableUrl: 'https://evil.com/doc' });

    console.log('[PROBE RESULT] Marketing Head Submit Status:', res.status, res.body);
  });

  it('probes whether Marketing Head can mark blocked a task owned by someone else', async () => {
    await WorkItem.findByIdAndUpdate(workItem._id, { status: 'In Progress' });
    const res = await request(app)
      .post(`/api/work/${workItem._id}/transition`)
      .set('Authorization', `Bearer ${headToken}`)
      .send({ toStatus: 'Blocked', blockerReason: 'Waiting for feedback', blockerNote: 'Probe block' });

    console.log('[PROBE RESULT] Marketing Head Block Status:', res.status, res.body);
  });

  it('probes whether Marketing Head can publish a task owned by someone else', async () => {
    await WorkItem.findByIdAndUpdate(workItem._id, { status: 'Approved' });
    const res = await request(app)
      .post(`/api/work/${workItem._id}/transition`)
      .set('Authorization', `Bearer ${headToken}`)
      .send({ toStatus: 'Published', publishedUrl: 'https://instagram.com/p/evil' });

    console.log('[PROBE RESULT] Marketing Head Publish Status:', res.status, res.body);
  });
});
