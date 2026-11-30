#!/usr/bin/env node
/**
 * apps/api/scripts/backfill-file-keys.js (docs/STORAGE.md)
 *
 * Fills the storage key fields on records saved before they existed, from the older fields:
 *   users         avatarStorageKey, avatarCdnUrl     from avatarUrl (or the older avatarStorageId)
 *   mediaitems    storageKey, cdnUrl                 from url (app files only; Drive links have none)
 *   chatmessages  attachments[].storageKey, .cdnUrl  from attachments[].storageUrl
 *   submissions   files[].storageKey, .cdnUrl        from files[].url (app files only)
 * The older fields are left as they are until a later cleanup. Files are not touched.
 *
 *   node scripts/backfill-file-keys.js                                  dry run (default): reads only
 *   node scripts/backfill-file-keys.js --confirm --db-name=<name>       writes
 *   Options: --allow-remote (remote database, with --db-name equal to the URI's database)
 *
 * cdnUrl = BUNNY_CDN_URL + "/" + key, a reference only (never used to serve a file). Without
 * BUNNY_CDN_URL the keys are still filled and cdnUrl is left empty; a later run fills it.
 * Safety (same rules as migrate-uploads-to-bunny.js):
 *   - local databases only (localhost / 127.0.0.1 / ::1), unless --allow-remote and --db-name
 *     equals the database in MONGODB_URI, even for a dry run;
 *   - --confirm needs --db-name equal to the URI's database;
 *   - refuses a URI without a database name, and marketing_portal_test;
 *   - a record whose key field is already set (and cdnUrl too, when it can be filled) is skipped,
 *     so a second run changes nothing.
 * Secrets are never printed.
 */
import path from 'path';
import { pathToFileURL } from 'url';
import { parseArgs, backfillFor, run } from './backfill-file-keys-core.js';

export { parseArgs, backfillFor, run };

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  // exitCode, not process.exit(): on Windows, exiting while sockets are closing can crash Node.
  run()
    .then(() => {
      process.exitCode = 0;
    })
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
}
