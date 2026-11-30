// scripts/backfill-file-keys.js against a disposable local database (never marketing_portal or
// marketing_portal_test): the dry run writes nothing; --confirm fills the key fields and cdnUrl
// from the older fields and leaves those as they are; a second run changes nothing; without
// BUNNY_CDN_URL only the keys are filled; remote databases need --allow-remote and a matching name.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'path';
import { spawn } from 'child_process';
import mongoose from 'mongoose';
import { backfillFor, parseArgs } from '../scripts/backfill-file-keys-core.js';

const SCRIPT = path.resolve(__dirname, '../scripts/backfill-file-keys.js');
const DB = `marketing_portal_backfillcheck_${process.pid}`;
const URI = `mongodb://127.0.0.1:27017/${DB}`;
const CDN = 'https://haca-files.example.invalid';
const CID = '0123456789abcdef01234567';
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const AVATAR = 'uploads/avatars/avatar-1b4e28ba-2fa1-41d2-883f-0016d3cca427.png';
const CLIP = 'uploads/2026/11/0f8fad5b-d9cb-469f-a165-70867728950e.mp4';
const CHAT = `uploads/chat/${CID}/${UUID}/notes.pdf`;
const DRIVE = 'https://drive.google.com/file/d/abc/view';

const run = (args = [], extraEnv = {}) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, NODE_ENV: 'development', MONGODB_URI: URI, STORAGE_DRIVER: 'local', BUNNY_CDN_URL: CDN, ...extraEnv },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
  });

describe('backfill-file-keys', () => {
  let conn;
  let db;
  const dump = async () => {
    const out = {};
    for (const name of ['users', 'mediaitems', 'chatmessages', 'submissions']) out[name] = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
    return JSON.parse(JSON.stringify(out));
  };
  const seed = async () => {
    await db.dropDatabase();
    await db.collection('users').insertMany([
      { _id: 1, email: 'a@example.invalid', avatarUrl: AVATAR, avatarStorageId: AVATAR },
      { _id: 2, email: 'b@example.invalid', avatarStorageId: 'avatar-2b4e28ba-2fa1-41d2-883f-0016d3cca427.png' }, // older: bare file name only
      { _id: 3, email: 'c@example.invalid', avatarUrl: null },
    ]);
    await db.collection('mediaitems').insertMany([
      { _id: 1, url: CLIP, storageId: CLIP },
      { _id: 2, url: DRIVE },
    ]);
    await db.collection('chatmessages').insertOne({ _id: 1, attachments: [{ fileName: 'notes.pdf', storageUrl: CHAT }] });
    await db.collection('submissions').insertOne({ _id: 1, files: [{ url: CLIP }, { url: DRIVE }] });
  };

  beforeAll(async () => {
    conn = await mongoose.createConnection(URI).asPromise();
    db = conn.db;
    await seed();
  }, 60000);
  afterAll(async () => {
    await db.dropDatabase();
    await conn.close();
  });

  it('the dry run lists what would change and writes nothing', async () => {
    const before = await dump();
    const res = await run();
    expect(res.code, res.out).toBe(0);
    expect(res.out).toContain('DRY RUN');
    expect(res.out).toContain('Records to update: 5 (users 2, mediaitems 1, chatmessages 1, submissions 1)');
    expect(await dump()).toEqual(before);
  }, 60000);

  it('--confirm needs the database name, then fills key fields and cdnUrl and keeps the older fields', async () => {
    expect((await run(['--confirm'])).out).toMatch(/--db-name must equal/);
    const res = await run(['--confirm', `--db-name=${DB}`]);
    expect(res.code, res.out).toBe(0);
    const after = await dump();
    expect(after.users[0]).toMatchObject({ avatarStorageKey: AVATAR, avatarCdnUrl: `${CDN}/${AVATAR}`, avatarUrl: AVATAR, avatarStorageId: AVATAR });
    expect(after.users[1]).toMatchObject({ avatarStorageKey: 'uploads/avatar-2b4e28ba-2fa1-41d2-883f-0016d3cca427.png' });
    expect(after.users[2]).not.toHaveProperty('avatarStorageKey');
    expect(after.mediaitems[0]).toMatchObject({ storageKey: CLIP, cdnUrl: `${CDN}/${CLIP}`, url: CLIP, storageId: CLIP });
    expect(after.mediaitems[1]).not.toHaveProperty('storageKey'); // a Drive link has no key
    expect(after.chatmessages[0].attachments[0]).toMatchObject({ storageUrl: CHAT, storageKey: CHAT, cdnUrl: `${CDN}/${CHAT}` });
    expect(after.submissions[0].files[0]).toMatchObject({ url: CLIP, storageKey: CLIP, cdnUrl: `${CDN}/${CLIP}` });
    expect(after.submissions[0].files[1]).toEqual({ url: DRIVE });

    // A second run changes nothing.
    const again = await run(['--confirm', `--db-name=${DB}`]);
    expect(again.out).toContain('Records to update: 0');
    expect(await dump()).toEqual(after);
  }, 60000);

  it('without BUNNY_CDN_URL only the keys are filled; a later run with it adds cdnUrl', async () => {
    await seed();
    const res = await run(['--confirm', `--db-name=${DB}`], { BUNNY_CDN_URL: '' });
    expect(res.out).toContain('left empty (BUNNY_CDN_URL is not set)');
    const mid = await dump();
    expect(mid.mediaitems[0].storageKey).toBe(CLIP);
    expect(mid.mediaitems[0]).not.toHaveProperty('cdnUrl');
    await run(['--confirm', `--db-name=${DB}`]);
    expect((await dump()).mediaitems[0].cdnUrl).toBe(`${CDN}/${CLIP}`);
  }, 60000);

  it('refuses remote databases without --allow-remote and a matching name, and the test database', async () => {
    const remote = 'mongodb+srv://user:secret@cluster0.example.invalid/haca_prod';
    const noFlag = await run([], { MONGODB_URI: remote });
    expect(noFlag.code).toBe(1);
    expect(noFlag.out).toMatch(/remote database/);
    expect(noFlag.out).not.toContain('secret');
    const wrongName = await run(['--allow-remote', '--db-name=other'], { MONGODB_URI: remote });
    expect(wrongName.out).toMatch(/--db-name must equal the database in MONGODB_URI \("haca_prod"\)/);
    const testDb = await run([], { MONGODB_URI: 'mongodb://127.0.0.1:27017/marketing_portal_test' });
    expect(testDb.out).toMatch(/test database/);
    expect(() => parseArgs(['--force'])).toThrow(/Unknown option/);
  }, 60000);

  it('backfillFor is a pure function of the record', () => {
    const keyOf = (v) => (typeof v === 'string' && v.startsWith('uploads/') ? v : null);
    expect(backfillFor('mediaitems', { url: CLIP, storageKey: CLIP, cdnUrl: `${CDN}/${CLIP}` }, { keyOf, cdnBase: CDN })).toBeNull();
    expect(backfillFor('mediaitems', { url: CLIP, storageKey: CLIP }, { keyOf, cdnBase: CDN })).toEqual({ storageKey: CLIP, cdnUrl: `${CDN}/${CLIP}` });
    expect(backfillFor('submissions', { files: [{ url: DRIVE }] }, { keyOf, cdnBase: CDN })).toBeNull();
  });
});
