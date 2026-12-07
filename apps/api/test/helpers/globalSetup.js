// Runs once, before any test file: the suite starts from the same test database every time:
// empty, plus the reference departments.
//
// Every file cleans up after itself, but a run that is stopped or crashes part-way never reaches
// its cleanup. What it leaves behind (people, steps, plans) is then visible to every file of the
// next run, and tests that look at "everyone who can take this step" see strangers. Emptying the
// database first means one run can never leak into the next.
//
// Only documents are removed: collections and their indexes stay, so nothing waits on an index
// build. The reference departments (what `seedReferenceData` creates at server start) are put
// back, so a file that approves plan rows does not depend on another file having seeded them
// first. Refuses anything but the local test database.
import mongoose from 'mongoose';
import { DEPARTMENTS } from '@mmp/shared';
import { TEST_DB_NAME, TEST_DB_URI } from './testDb.js';

export default async function setup() {
  const conn = await mongoose.createConnection(TEST_DB_URI, { serverSelectionTimeoutMS: 10000 }).asPromise();
  try {
    const host = conn.host;
    const name = conn.db.databaseName;
    if (name !== TEST_DB_NAME || !['127.0.0.1', 'localhost'].includes(host)) {
      throw new Error(`Test setup refuses to clear "${name}" on "${host}": only ${TEST_DB_NAME} on this machine.`);
    }
    const collections = await conn.db.listCollections({}, { nameOnly: true }).toArray();
    for (const { name: coll } of collections) {
      if (coll.startsWith('system.')) continue;
      await conn.db.collection(coll).deleteMany({});
    }
    const now = new Date();
    await conn.db
      .collection('departments')
      .insertMany(DEPARTMENTS.map((d) => ({ name: d.name, code: d.code, type: d.code, isActive: true, createdAt: now, updatedAt: now, __v: 0 })));
  } finally {
    await conn.close();
  }
}
