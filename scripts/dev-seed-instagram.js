#!/usr/bin/env node
/**
 * scripts/dev-seed-instagram.js
 *
 * DEV ONLY: adds two published items with Instagram live links (one Static Post, one Reel, each
 * with a Published Post step) to a LOCAL database, to try the Published cards with real posts.
 *
 * - Refuses anything but a local MongoDB (127.0.0.1, localhost, ::1), refuses NODE_ENV=production,
 *   and refuses the test database (marketing_portal_test, which the test runs empty).
 * - Dry run by default: prints what it would do. --confirm applies.
 * - --undo removes only the rows this script added (topic prefix "DEVSEED IG ").
 * - The links are arguments, never stored in the repo:
 *     node scripts/dev-seed-instagram.js --post=<instagram /p/ url> --reel=<instagram /reel/ url> [--confirm]
 *     node scripts/dev-seed-instagram.js --undo [--confirm]
 *   --uri=<mongodb://127.0.0.1:27017/marketing_portal> (default) to pick the local database.
 */
import mongoose from 'mongoose';
import { ContentPiece } from '../apps/api/src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../apps/api/src/modules/workItems/model.js';
import { Person } from '../apps/api/src/modules/people/model.js';

const PREFIX = 'DEVSEED IG ';
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  })
);
const uri = args.uri || 'mongodb://127.0.0.1:27017/marketing_portal';
const apply = Boolean(args.confirm);
const say = (...m) => console.log(apply ? '' : '[dry run]', ...m);

function refuseUnlessLocal(connection) {
  const host = connection.host;
  const name = connection.db.databaseName;
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing: NODE_ENV=production.');
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error(`Refusing: "${host}" is not a local database.`);
  if (/_test$/.test(name)) throw new Error(`Refusing: "${name}" is the test database.`);
  return name;
}

const isInstagram = (url, kind) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)instagram\.com$/.test(u.hostname) && new RegExp(`^/${kind}/[A-Za-z0-9_-]+/?$`).test(u.pathname);
  } catch {
    return false;
  }
};

async function undo() {
  const pieces = await ContentPiece.find({ topic: new RegExp(`^${PREFIX}`) }).select('_id topic').lean();
  const steps = await WorkItem.countDocuments({ contentPieceId: { $in: pieces.map((p) => p._id) } });
  say(`remove ${pieces.length} pieces (${pieces.map((p) => p.topic).join(', ') || 'none'}) and their ${steps} steps`);
  if (!apply) return;
  await WorkItem.deleteMany({ contentPieceId: { $in: pieces.map((p) => p._id) } });
  await ContentPiece.deleteMany({ _id: { $in: pieces.map((p) => p._id) } });
  console.log('removed');
}

async function seed() {
  if (!isInstagram(args.post, 'p')) throw new Error('--post must be an https://www.instagram.com/p/<code>/ link.');
  if (!isInstagram(args.reel, 'reel')) throw new Error('--reel must be an https://www.instagram.com/reel/<code>/ link.');
  if (await ContentPiece.exists({ topic: new RegExp(`^${PREFIX}`) })) throw new Error('Already seeded: run --undo --confirm first.');
  const owner = await Person.findOne({ status: 'active', role: { $in: ['sm_manager', 'admin'] } }).select('_id name role').lean();
  if (!owner) throw new Error('No active sm_manager or admin in this database to own the steps.');
  const dept = await mongoose.connection.db.collection('departments').findOne({});
  if (!dept) throw new Error('No department in this database.');
  const day = (d) => new Date(`2026-12-${d}T10:00:00+05:30`);
  const items = [
    { topic: `${PREFIX}photo post`, type: 'Static Post', pipeline: 'design', first: 'Design', liveUrl: args.post, on: '27' },
    { topic: `${PREFIX}reel`, type: 'Reel', pipeline: 'reel_a', first: 'Edit', liveUrl: args.reel, on: '26' },
  ];
  for (const it of items) say(`add "${it.topic}" (${it.type}), posted ${it.on} Dec 2026, steps ${it.first} + Post owned by ${owner.name} (${owner.role})`);
  if (!apply) return;
  for (const it of items) {
    const piece = await ContentPiece.create({
      planId: new mongoose.Types.ObjectId(),
      topic: it.topic,
      contentType: it.type,
      pipeline: it.pipeline,
      postingDate: day(it.on),
      status: 'In Progress',
      calendar: 'sm',
      publishedAt: day(it.on),
      liveUrl: it.liveUrl,
      needsScript: false,
      needsShoot: false,
      needsContent: false,
    });
    const base = { workType: it.type, contentPieceId: piece._id, departmentId: dept._id, ownerId: owner._id, deadline: day(it.on), calendar: 'sm', isLocked: false };
    await WorkItem.create({ ...base, title: `${it.topic} ${it.first}`, stageKey: it.first, stageOrder: 1, status: 'Approved', reviewRequired: true, approvedAt: day(String(Number(it.on) - 1)) });
    await WorkItem.create({ ...base, title: `${it.topic} Post`, stageKey: 'Post', stageOrder: 2, status: 'Published', reviewRequired: false, postedAt: day(it.on), publishedUrl: it.liveUrl });
  }
  console.log('seeded');
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
try {
  const name = refuseUnlessLocal(mongoose.connection);
  console.log(`database: ${name} on ${mongoose.connection.host}${apply ? '' : ' (dry run; --confirm to apply)'}`);
  await (args.undo ? undo() : seed());
} finally {
  await mongoose.disconnect();
}
