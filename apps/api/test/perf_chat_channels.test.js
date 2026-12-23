import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { Channel } from '../src/modules/chat/channel.model.js';
import { ChannelMember } from '../src/modules/chat/channelMember.model.js';
import { ChatMessage } from '../src/modules/chat/chatMessage.model.js';
import { AccessRequest } from '../src/modules/access/model.js';
import * as chat from '../src/modules/chat/service.js';
import { approveAccessRequest } from '../src/modules/access/service.js';
import { changePersonAccess } from '../src/modules/accessConfig/personAccess.service.js';
import { syncTeamChat } from '../scripts/sync-team-chat.js';
import { legacyListUserChannels } from './fixtures/legacyChatChannels.js';

/**
 * Phase PERF: GET /api/chat/channels is read only, with unread and member counts from
 * aggregations and one DM lookup. Same JSON as before; Team Chat membership follows approval,
 * role and status changes instead, and scripts/sync-team-chat.js fixes an existing database.
 */

const json = (v) => JSON.parse(JSON.stringify(v));
const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const salt = `pc-${Date.now()}-${Math.round(Math.random() * 1e6)}`;

describe('Phase PERF: chat channel list', () => {
  const P = {};
  let team;

  const isTeamMember = async (id) => Boolean(await ChannelMember.exists({ channelId: team._id, userId: id }));

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    for (const [k, role] of [['admin', 'admin'], ['a', 'executive'], ['b', 'executive'], ['c', 'sm_manager'], ['head', 'creative_head']]) {
      P[k] = await Person.create({ name: `PerfChat ${k}`, email: `${k}.${salt}@perf-chat.test`, role, status: 'active', preferredName: k === 'b' ? 'Bee' : undefined });
      P[k].userId = String(P[k]._id); // as the auth middleware sets it
    }
    team = await chat.ensureTeamChatChannel();
    const group = await chat.createGroupChannel(P.a, { name: `PerfChat group ${salt}`, memberIds: [String(P.b._id), String(P.c._id)] });
    const dm = await chat.getOrCreateDMChannel(P.a, String(P.b._id));
    const groupId = group._id || group.id;
    const dmId = dm._id || dm.id;
    await chat.sendMessage(team._id, P.a, { content: 'hello team' });
    await chat.sendMessage(team._id, P.b, { content: 'hi' });
    await chat.sendMessage(groupId, P.c, { content: 'group one' });
    await chat.sendMessage(groupId, P.b, { content: 'group two' });
    await chat.markChannelAsRead(groupId, P.a._id);
    await chat.sendMessage(groupId, P.c, { content: 'after read' });
    const deleted = await chat.sendMessage(dmId, P.b, { content: 'dm to delete' });
    await chat.sendMessage(dmId, P.b, { content: 'dm kept' });
    await ChatMessage.updateOne({ _id: deleted._id || deleted.id }, { $set: { isDeleted: true } });
  });

  afterAll(async () => {
    const ids = Object.values(P).map((p) => p._id);
    const channels = await Channel.find({ $or: [{ createdById: { $in: ids } }, { name: new RegExp(salt) }] }).select('_id').lean();
    await ChatMessage.deleteMany({ authorId: { $in: ids } });
    await ChannelMember.deleteMany({ userId: { $in: ids } });
    await Channel.deleteMany({ _id: { $in: channels.map((c) => c._id) }, type: { $ne: 'team' } });
    await AccessRequest.deleteMany({ email: new RegExp(`${salt}@perf-chat\\.test$`) });
    await Person.deleteMany({ email: new RegExp(`${salt}@perf-chat\\.test$`) });
  });

  it('every person gets the same JSON as the old per-channel version', async () => {
    for (const k of Object.keys(P)) {
      const before = json(await legacyListUserChannels(String(P[k]._id), P[k].role));
      const after = json(await chat.listUserChannels(String(P[k]._id), P[k].role));
      expect(after, k).toEqual(before);
      expect(after.length, k).toBeGreaterThan(0);
    }
    const a = json(await chat.listUserChannels(String(P.a._id)));
    const dmRow = a.find((c) => c.type === 'dm');
    expect(dmRow).toMatchObject({ name: 'Bee', unreadCount: 1, membersCount: 2 });
    expect(a.find((c) => c.type === 'group')).toMatchObject({ unreadCount: 1, membersCount: 3 });
  });

  it('GET /api/chat/channels writes nothing', async () => {
    const before = await ChannelMember.countDocuments({});
    await ChannelMember.deleteOne({ channelId: team._id, userId: P.head._id });
    const res = await request(app).get('/api/chat/channels').set('Authorization', `Bearer ${tokenFor(P.head)}`);
    expect(res.status).toBe(200);
    expect(await isTeamMember(P.head._id)).toBe(false);
    // The script puts it back (dry run first: nothing written).
    const dry = await syncTeamChat({ log: () => {} });
    expect(dry.applied).toBe(false);
    expect(dry.add.map((u) => String(u._id))).toContain(String(P.head._id));
    expect(await isTeamMember(P.head._id)).toBe(false);
    const applied = await syncTeamChat({ confirm: true, log: () => {} });
    expect(applied.applied).toBe(true);
    expect(await isTeamMember(P.head._id)).toBe(true);
    expect((await syncTeamChat({ log: () => {} })).add.map((u) => String(u._id))).not.toContain(String(P.head._id));
    expect(await ChannelMember.countDocuments({})).toBe(before);
  });

  it('a newly approved person is in Team Chat without calling GET /channels first', async () => {
    const reqDoc = await AccessRequest.create({
      name: 'PerfChat new', email: `new.${salt}@perf-chat.test`, phone: '+919800000001', department: 'SEO & Content',
      jobRole: 'Writer', requestedRole: 'executive', reason: 'Phase PERF test',
    });
    await approveAccessRequest(reqDoc._id, { assignedRole: 'executive', jobRole: 'Writer' }, P.admin);
    const person = await Person.findOne({ email: `new.${salt}@perf-chat.test` });
    P.newcomer = person;
    expect(await isTeamMember(person._id)).toBe(true);
  });

  it('suspending and reactivating a person updates Team Chat without GET /channels', async () => {
    await changePersonAccess(P.c, { status: 'suspended' }, P.admin);
    expect(await isTeamMember(P.c._id)).toBe(false);
    await changePersonAccess(await Person.findById(P.c._id), { status: 'active' }, P.admin);
    expect(await isTeamMember(P.c._id)).toBe(true);
  });
});
