// Bunny-only storage (docs/STORAGE.md). With the Bunny driver:
//  - no upload path writes a file into apps/api/uploads (work files, profile photos, chat files,
//    clips, chat messages), and the folder is never served: /uploads and /api/uploads/files are 404
//    even for a file that is there;
//  - records keep one storage key field plus an unsigned cdnUrl reference; responses still give a
//    fresh signed URL in the old URL field and never show the key fields.
// The driver is swapped to a mock Bunny server; no real Bunny call is made.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { storageKeyOf } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { MediaItem } from '../src/modules/media/model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { Channel } from '../src/modules/chat/channel.model.js';
import { ChannelMember } from '../src/modules/chat/channelMember.model.js';
import { ChatMessage } from '../src/modules/chat/chatMessage.model.js';
import { setStorageDriver, cdnUrlOf } from '../src/lib/storage/index.js';
import { createBunnyDriver } from '../src/lib/storage/bunnyDriver.js';
import { LOCAL_UPLOADS_ROOT } from '../src/lib/storage/localDriver.js';
import { signFileRefs } from '../src/lib/storage/signFileRefs.js';
import { setWorkspacesLockedForTests } from '../src/lib/workspaceLock.js';
import { startMockBunny } from './helpers/mockBunny.js';

const TAG = 'BUNNYONLY';
const DOMAIN = '@bunny-only-test.com';
const EMAIL = /@bunny-only-test\.com$/;
const oid = () => new mongoose.Types.ObjectId();

/** Every file under apps/api/uploads (relative paths). */
function localFiles(dir = LOCAL_UPLOADS_ROOT, root = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? localFiles(p, root) : [path.relative(root, p)];
  });
}

describe('Bunny-only storage', () => {
  const P = {};
  const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
  const person = async (key, role, extra = {}) => (P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}${DOMAIN}`, role, status: 'active', ...extra }));
  let bunny;
  let previousDriver;
  let step;
  let channel;
  let before;

  const cleanup = async () => {
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const pieces = (await ContentPiece.find({ topic: new RegExp(`^${TAG}`) }).select('_id').lean()).map((p) => p._id);
    const steps = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((s) => s._id);
    await MediaItem.deleteMany({ stageItemId: { $in: steps } });
    await WorkItem.deleteMany({ _id: { $in: steps } });
    await ContentPiece.deleteMany({ _id: { $in: pieces } });
    const channels = (await Channel.find({ name: new RegExp(`^${TAG}`) }).select('_id').lean()).map((c) => c._id);
    await ChatMessage.deleteMany({ channelId: { $in: channels } });
    await ChannelMember.deleteMany({ $or: [{ channelId: { $in: channels } }, { userId: { $in: people } }] });
    await Channel.deleteMany({ _id: { $in: channels } });
    await Person.deleteMany({ email: EMAIL });
  };

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    await cleanup();
    bunny = await startMockBunny();
    setWorkspacesLockedForTests(false);
    previousDriver = setStorageDriver(createBunnyDriver({ storageZone: bunny.zone, storageHost: bunny.storageHost, storageKey: bunny.accessKey, cdnUrl: bunny.cdnUrl, tokenKey: bunny.tokenKey }));
    await person('owner', 'executive', { jobRole: 'Cinematographer' });
    await person('cl', 'creative_lead');
    const piece = await ContentPiece.create({ planId: oid(), topic: `${TAG} piece`, contentType: 'Reel', pipeline: 'reel_b', postingDate: new Date(Date.now() + 9 * 864e5), status: 'In Progress', calendar: 'sm' });
    step = await WorkItem.create({ title: `${TAG} Shoot`, workType: 'Reel', stageKey: 'Shoot', stageOrder: 1, status: 'In Progress', calendar: 'sm', ownerId: P.owner._id, departmentId: oid(), contentPieceId: piece._id, deadline: new Date(Date.now() + 4 * 864e5) });
    channel = await Channel.create({ type: 'group', name: `${TAG} group`, createdById: P.cl._id });
    for (const k of ['owner', 'cl']) await ChannelMember.create({ channelId: channel._id, userId: P[k]._id, role: k === 'cl' ? 'owner' : 'member' });
    before = new Set(localFiles());
  }, 60000);

  afterAll(async () => {
    setWorkspacesLockedForTests(null);
    setStorageDriver(previousDriver);
    await cleanup();
    await bunny.close();
  }, 60000);

  it('no upload writes a file into apps/api/uploads', async () => {
    // Work file
    const work = await request(app).post('/api/uploads/file').set(as('owner')).attach('file', Buffer.from('fake mp4'), { filename: 'cut.mp4', contentType: 'video/mp4' });
    expect(work.status, JSON.stringify(work.body)).toBe(201);
    const workKey = storageKeyOf(work.body.data.url);
    expect(bunny.files.has(workKey)).toBe(true);

    // Profile photo
    const photo = await request(app).post('/api/me/avatar').set(as('owner')).attach('file', Buffer.from('png'), { filename: 'me.png', contentType: 'image/png' });
    expect(photo.status, JSON.stringify(photo.body)).toBe(200);
    expect(bunny.files.has(storageKeyOf(photo.body.data.avatarUrl))).toBe(true);

    // Chat files, then a message that uses one
    const chat = await request(app).post(`/api/chat/upload?channelId=${channel._id}`).set(as('owner')).attach('files', Buffer.from('png'), { filename: 'pic.png', contentType: 'image/png' });
    expect(chat.status, JSON.stringify(chat.body)).toBe(201);
    const chatKey = storageKeyOf(chat.body.attachments[0].storageUrl);
    expect(bunny.files.has(chatKey)).toBe(true);
    const sent = await request(app).post(`/api/chat/channels/${channel._id}/messages`).set(as('owner')).send({ content: 'pic', attachments: [{ storageUrl: chat.body.attachments[0].storageUrl }] });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);

    // A clip saved from the uploaded work file
    const clip = await request(app).post(`/api/work/${step._id}/clips`).set(as('owner')).send({ url: work.body.data.url, title: `${TAG} clip`, kind: 'video' });
    expect(clip.status, JSON.stringify(clip.body)).toBeLessThan(300);

    // Nothing new on this machine.
    expect(localFiles().filter((f) => !before.has(f))).toEqual([]);
  });

  it('/uploads and /api/uploads/files answer 404, even for a file in the folder', async () => {
    const rel = `bunny-only-probe-${Date.now()}.txt`;
    fs.mkdirSync(LOCAL_UPLOADS_ROOT, { recursive: true });
    fs.writeFileSync(path.join(LOCAL_UPLOADS_ROOT, rel), 'local');
    try {
      for (const url of [`/uploads/${rel}`, `/api/uploads/files/${rel}`]) {
        const res = await request(app).get(url);
        expect(res.status, url).toBe(404);
        expect(res.text).not.toContain('local');
      }
    } finally {
      fs.rmSync(path.join(LOCAL_UPLOADS_ROOT, rel), { force: true });
    }
  });

  it('records keep one storage key field and an unsigned cdnUrl reference', async () => {
    const ref = (key) => `${bunny.cdnUrl.replace(/\/+$/, '')}/${key}`;

    // Profile photo: avatarStorageKey + avatarCdnUrl; avatarUrl keeps the key until the cleanup; no avatarStorageId.
    const me = await Person.findById(P.owner._id).lean();
    expect(me.avatarStorageKey).toMatch(/^uploads\/avatars\/avatar-[0-9a-f-]{36}\.png$/);
    expect(me.avatarCdnUrl).toBe(ref(me.avatarStorageKey));
    expect(me.avatarUrl).toBe(me.avatarStorageKey);
    expect(me.avatarStorageId ?? null).toBeNull();

    // Chat attachment
    const msg = await ChatMessage.findOne({ channelId: channel._id, 'attachments.0': { $exists: true } }).lean();
    const att = msg.attachments[0];
    expect(att.storageKey).toBe(att.storageUrl);
    expect(att.cdnUrl).toBe(ref(att.storageKey));

    // Clip: storageKey + cdnUrl; the old storageId duplicate is not written.
    const clip = await MediaItem.findOne({ stageItemId: step._id }).lean();
    expect(clip.storageKey).toBe(clip.url);
    expect(clip.cdnUrl).toBe(ref(clip.storageKey));
    expect(clip.storageId || '').toBe('');

    // Submission files: the key fields follow url on save; a Drive link has none.
    const sub = new Submission({ files: [{ url: clip.storageKey }, { url: 'https://drive.google.com/file/d/abc/view' }] });
    await sub.validate().catch(() => {}); // other required fields are not the point here
    expect(sub.files[0].storageKey).toBe(clip.storageKey);
    expect(sub.files[0].cdnUrl).toBe(ref(clip.storageKey));
    expect(sub.files[1].storageKey).toBeNull();
    expect(sub.files[1].cdnUrl).toBeNull();

    // cdnUrl is unsigned: the Pull Zone refuses it.
    expect((await fetch(clip.cdnUrl)).status).toBe(403);
  });

  it('responses give a fresh signed URL in the old field and never show the key fields', async () => {
    const res = await request(app).get('/api/auth/me').set(as('owner'));
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/avatarStorageKey|avatarCdnUrl|avatarStorageId/);
    expect(res.body.user.avatarUrl).toMatch(/\?token=HS256-[^&]+&expires=\d+$/);

    // The key field is read first: a record whose old field differs is served from its key.
    const out = signFileRefs({
      avatarUrl: 'uploads/avatars/avatar-old.png',
      avatarStorageKey: 'uploads/avatars/avatar-new.png',
      avatarCdnUrl: 'https://example.invalid/x',
      attachments: [{ storageUrl: 'uploads/chat/65a1b2c3d4e5f60718293a4b/1b4e28ba-2fa1-41d2-883f-0016d3cca427/old.png', storageKey: 'uploads/chat/65a1b2c3d4e5f60718293a4b/1b4e28ba-2fa1-41d2-883f-0016d3cca427/new.png', cdnUrl: 'ref' }],
      files: [{ url: 'uploads/2026/11/a.mp4', storageKey: 'uploads/2026/11/a.mp4', cdnUrl: 'ref' }],
      onlyKey: { storageKey: 'uploads/2026/11/b.mp4' },
    });
    expect(out.avatarUrl).toContain('/uploads/avatars/avatar-new.png?token=');
    expect(out).not.toHaveProperty('avatarStorageKey');
    expect(out).not.toHaveProperty('avatarCdnUrl');
    expect(out.attachments[0].storageUrl).toContain('/uploads/chat/65a1b2c3d4e5f60718293a4b/1b4e28ba-2fa1-41d2-883f-0016d3cca427/new.png?token=');
    expect(out.attachments[0]).not.toHaveProperty('cdnUrl');
    expect(out.files[0]).toEqual({ url: expect.stringContaining('/uploads/2026/11/a.mp4?token=') });
    expect(out.onlyKey.url).toContain('/uploads/2026/11/b.mp4?token=');
  });

  it('the local driver has no cdnUrl reference', () => {
    const bunnyDriver = setStorageDriver(previousDriver);
    try {
      expect(cdnUrlOf('uploads/2026/11/a.mp4')).toBeNull();
    } finally {
      setStorageDriver(bunnyDriver);
    }
  });
});
