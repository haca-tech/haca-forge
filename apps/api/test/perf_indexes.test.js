import { describe, it, expect, beforeAll } from 'vitest';
import mongoose from 'mongoose';
import { WorkItem } from '../src/modules/workItems/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { planIndexes, syncIndexes, run as runSyncIndexes } from '../scripts/sync-indexes.js';
import { run as runSyncTeamChat } from '../scripts/sync-team-chat.js';

/**
 * Phase PERF: the new indexes are declared in the schemas, and scripts/sync-indexes.js only plans
 * (dry run by default) indexes that the schemas declare, never drops, and refuses unsafe targets.
 */

const NEW_INDEXES = [
  [WorkItem, { updatedAt: 1 }],
  [ContentPiece, { 'pendingEdit.status': 1 }],
];
const declared = (model, keys) => model.schema.indexes().some(([k]) => JSON.stringify(k) === JSON.stringify(keys));

describe('Phase PERF: indexes', () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
  });

  it('every new index is declared in its schema', () => {
    for (const [model, keys] of NEW_INDEXES) expect(declared(model, keys), `${model.modelName} ${JSON.stringify(keys)}`).toBe(true);
  });

  it('the plan only ever creates indexes the schemas declare', async () => {
    const plan = await planIndexes();
    expect(plan.length).toBeGreaterThan(10);
    for (const p of plan) {
      for (const c of p.create) expect(declared(mongoose.model(p.model), c.keys), `${p.model} ${JSON.stringify(c.keys)}`).toBe(true);
    }
  });

  it('a dry run writes nothing', async () => {
    const before = JSON.stringify(await WorkItem.listIndexes().catch(() => []));
    const result = await syncIndexes({ log: () => {} });
    expect(result.created).toBe(0);
    expect(JSON.stringify(await WorkItem.listIndexes().catch(() => []))).toBe(before);
  });

  it('both scripts refuse a missing --db-name, a remote database and the test database', async () => {
    for (const run of [runSyncIndexes, runSyncTeamChat]) {
      await expect(run({ argv: [], uri: 'mongodb://127.0.0.1:27017/some_db', log: () => {} })).rejects.toThrow(/--db-name/);
      await expect(run({ argv: ['--db-name=prod'], uri: 'mongodb+srv://user:pw@cluster0.example.net/prod', log: () => {} })).rejects.toThrow(/remote/);
      await expect(run({ argv: ['--db-name=marketing_portal_test'], uri: 'mongodb://127.0.0.1:27017/marketing_portal_test', log: () => {} })).rejects.toThrow(/test database/);
    }
  });
});
