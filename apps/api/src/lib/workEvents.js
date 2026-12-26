import mongoose from 'mongoose';
import { withinCalendarScope } from '@mmp/shared';
import { getSocketServer } from './socketHub.js';
import { logger } from './logger.js';
import { isOwnScope, seesAll } from './roleAccess.js';
import { workChangeStore, idText } from './workChangeTracking.js';

export { trackChanges } from './workChangeTracking.js';

/**
 * Phase PERF: live updates for steps. While a write request runs (not GET/HEAD/OPTIONS), every
 * WorkItem and ContentPiece it changes is recorded; when the response succeeds, `work:changed`
 * { workItemIds, pieceIds } goes to the people allowed to see those steps:
 *   - anyone who owns a step on the piece (workers see only their own pieces);
 *   - the roles that see all work (admin, heads, leads, SM Manager, Viewer) within their calendars.
 * Never to an own-scope person (executive) with no step on the piece. Ids only, no content.
 * Requests that only read (including My Work's unlock writes on GET) never emit.
 */

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Express middleware: track this write request's step and piece changes; emit on success. */
export function workChangeTracker(req, res, next) {
  if (READS.has(req.method)) return next();
  const changes = { workItemIds: new Set(), pieceIds: new Set() };
  res.on('finish', () => {
    if (res.statusCode >= 400 || (!changes.workItemIds.size && !changes.pieceIds.size)) return;
    emitWorkChanged({ workItemIds: [...changes.workItemIds], pieceIds: [...changes.pieceIds] }).catch((err) =>
      logger.warn({ err: err.message }, 'work:changed emit failed')
    );
  });
  return workChangeStore.run(changes, next);
}

/** Who may receive `work:changed` for these steps and pieces (active people only). */
export async function workChangedRecipients({ workItemIds = [], pieceIds = [] }) {
  const WorkItem = mongoose.model('WorkItem');
  const ContentPiece = mongoose.model('ContentPiece');
  const Person = mongoose.model('Person');
  const direct = workItemIds.length
    ? await WorkItem.find({ _id: { $in: workItemIds } }).select('contentPieceId ownerId calendar').lean()
    : [];
  const pieces = [...new Set([...pieceIds.map(String), ...direct.map((s) => idText(s.contentPieceId)).filter(Boolean)])];
  const onPieces = pieces.length ? await WorkItem.find({ contentPieceId: { $in: pieces } }).select('ownerId calendar').lean() : [];
  const pieceCalendars = pieces.length ? await ContentPiece.find({ _id: { $in: pieces } }).select('calendar').lean() : [];
  const calendars = new Set([...direct, ...onPieces, ...pieceCalendars].map((d) => d.calendar || 'sm'));
  const owners = new Set([...direct, ...onPieces].map((s) => idText(s.ownerId)).filter(Boolean));

  const people = await Person.find({ status: 'active' }).select('_id role status calendarScope').lean();
  return people.filter((p) => {
    if (owners.has(String(p._id))) return true;
    if (isOwnScope(p) || !seesAll(p)) return false;
    return [...calendars].some((cal) => withinCalendarScope(p, cal));
  });
}

export async function emitWorkChanged({ workItemIds = [], pieceIds = [] }) {
  const io = getSocketServer();
  if (!io) return [];
  const recipients = await workChangedRecipients({ workItemIds, pieceIds });
  const payload = { workItemIds, pieceIds };
  for (const p of recipients) io.to(`user:${p._id}`).emit('work:changed', payload);
  return recipients;
}
