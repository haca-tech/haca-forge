// Runs once, before any test file: the suite starts from an empty test database.
//
// Every file cleans up after itself, but a run that is stopped or crashes part-way never reaches
// its cleanup. What it leaves behind (people, steps, plans) is then visible to every file of the
// next run, and tests that look at "everyone who can take this step" see strangers. Emptying the
// database first means one run can never leak into the next.
//
// Only documents are removed: collections and their indexes stay, so nothing waits on an index
// build. Refuses anything but the local test database.
import mongoose from 'mongoose';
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
  } finally {
    await conn.close();
  }
}
