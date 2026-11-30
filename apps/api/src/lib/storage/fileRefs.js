import path from 'path';
import { storageKeyOf } from '@mmp/shared';
import { cdnUrlOf } from './index.js';

/**
 * Stored file references (docs/STORAGE.md). A record stores the file's storage key (its Bunny path,
 * "uploads/2026/11/<id>.mp4") in a key field, plus `cdnUrl`: the plain, unsigned Pull Zone address
 * of that key, kept only as a reference for people reading the database. It is never used to serve
 * a file: the Pull Zone needs a signed URL, which the API makes fresh for every response.
 *
 * Until the later cleanup, the older field (avatarUrl, storageUrl, url) keeps holding the same key,
 * so code that still reads it works. New code reads the key field first (keyOf / avatarKeyOf).
 */

/** { storageKey, cdnUrl } for an app file (key, "/uploads/..." or signed URL); nulls for anything else. */
export function fileRefOf(value) {
  const key = storageKeyOf(value);
  return key ? { storageKey: key, cdnUrl: cdnUrlOf(key) } : { storageKey: null, cdnUrl: null };
}

/** The storage key of a record's file: the key field first, then the older field. */
export function keyOf(record, legacyField = 'url', keyField = 'storageKey') {
  if (!record) return null;
  return storageKeyOf(record[keyField]) || storageKeyOf(record[legacyField]) || null;
}

/**
 * A person's profile photo key: avatarStorageKey, then the older avatarUrl, then avatarStorageId
 * (older records held a bare file name there).
 */
export function avatarKeyOf(person) {
  if (!person) return null;
  const legacyId = person.avatarStorageId ? storageKeyOf(`uploads/${path.basename(String(person.avatarStorageId))}`) : null;
  return storageKeyOf(person.avatarStorageKey) || storageKeyOf(person.avatarUrl) || legacyId || null;
}

/**
 * Set (or clear, with null) a person's profile photo. The key goes in avatarStorageKey and its
 * reference in avatarCdnUrl; avatarUrl keeps the same key until the cleanup; avatarStorageId (the
 * old duplicate) is no longer written.
 */
export function setAvatarFields(person, key) {
  const ref = key ? fileRefOf(key) : { storageKey: null, cdnUrl: null };
  person.avatarStorageKey = ref.storageKey;
  person.avatarCdnUrl = ref.cdnUrl;
  person.avatarUrl = ref.storageKey;
  person.avatarStorageId = undefined;
  return person;
}
