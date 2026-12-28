import {
  CALENDAR_KEYS,
  CALENDARS,
  dateKeyOf,
  deliverableTypeLabel,
  isMonthKey,
  istDayStart,
  livePlatformOf,
  livePostUrlError,
  normalizeRole,
  storageKeyOf,
  toEmbed,
  youtubeThumbnailUrl,
} from '@mmp/shared';
import { ContentPiece } from '../calendar/contentPiece.model.js';
import mongoose from 'mongoose';
import { WorkItem } from '../workItems/model.js';
import { Submission } from '../submissions/model.js';
import { avatarKeyOf } from '../../lib/storage/fileRefs.js';
import { ActivityEvent } from '../activity/model.js';
import { approvedOutputOf, canSeeStepOutput } from '../workItems/access.js';
import { outputItems } from '../workItems/handoff.js';
import { logActivity } from '../activity/service.js';
import { hasPermission, isOwnScope } from '../../lib/roleAccess.js';

/**
 * Published page: what went live and what was handed over. Read-only (except Edit live link).
 *
 * Membership follows the report engine's Completed rule (shared reports.ts, completionOf):
 * - Posted: a live (not skipped) Post step with status Published. Date: the step's postedAt, else
 *   the piece's publishedAt (IST day). Live link: the piece's liveUrl, else the step's publishedUrl.
 * - Handed over: no live Post step, and the last live step (by stage order) is finished (Approved
 *   or Published). Date: that step's approvedAt (IST day).
 * On time: the date (IST) is on or before the planned publish date; no date counts as on time.
 *
 * Filtering, search, counting and paging run in the database: a fixed number of queries per
 * request whatever the number of items (no per-item queries). Leadership, admin and the SM Manager
 * see every piece; a worker (executive) only pieces where they owned a step. Names only.
 */

const FINISHED = ['Approved', 'Published'];
export const PUBLISHED_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 60;
export const PUBLISHED_TABS = ['posted', 'handed_over'];
/** Calendar filter value for pieces saved without a calendar. */
export const NO_CALENDAR = 'none';
const NO_CALENDAR_NAME = 'No calendar';

function badRequest(message, field) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'INVALID_FILTER';
  error.details = { field };
  return error;
}

function httpError(status, code, message) {
  const error = new Error(message);
  error.statusCode = status;
  error.code = code;
  return error;
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nextMonthKey = (month) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
/** The IST month as a time range: [00:00 IST on the 1st, 00:00 IST on the next 1st). */
const monthRange = (month) => ({ $gte: istDayStart(`${month}-01`), $lt: istDayStart(`${nextMonthKey(month)}-01`) });
const userIdOf = (user) => String(user._id || user.userId || user.id || '');
export const calendarNameOf = (key) => (key ? CALENDARS[key]?.name || key : NO_CALENDAR_NAME);

/** Filters from the query string; throws 400 on a malformed one. */
export function parsePublishedQuery(query = {}) {
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const tab = str(query.tab) || 'posted';
  const month = str(query.month);
  const calendar = str(query.calendar);
  const type = str(query.type).slice(0, 60);
  const q = str(query.q || query.search).slice(0, 100);
  if (!PUBLISHED_TABS.includes(tab)) throw badRequest(`Unknown tab "${tab}".`, 'tab');
  if (month && month !== 'all' && !isMonthKey(month)) throw badRequest('Month must be YYYY-MM.', 'month');
  if (calendar && calendar !== NO_CALENDAR && !CALENDAR_KEYS.includes(calendar)) throw badRequest(`Unknown calendar "${calendar}".`, 'calendar');
  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(query.limit) || PUBLISHED_PAGE_SIZE)));
  return { tab, month: month === 'all' ? '' : month, calendar, type, q, page, limit };
}

/** Workers: the pieces where they owned a step (one query). Null for everyone else. */
async function scopeOf(user) {
  if (!isOwnScope(normalizeRole(user.role))) return null;
  return WorkItem.distinct('contentPieceId', { ownerId: userIdOf(user), contentPieceId: { $ne: null } });
}

const PIECE_PROJECT = { topic: 1, contentType: 1, calendar: 1, postingDate: 1, publishedAt: 1, liveUrl: 1 };
const lookupPiece = [
  { $lookup: { from: ContentPiece.collection.name, localField: '_id', foreignField: '_id', as: 'piece' } },
  { $unwind: '$piece' },
  { $project: { date: 1, postedAt: 1, publishedUrl: 1, stepId: 1, 'piece._id': 1, ...Object.fromEntries(Object.keys(PIECE_PROJECT).map((k) => [`piece.${k}`, 1])) } },
];

/**
 * One aggregation per tab: one row per piece with { _id (piece), date, stepId, publishedUrl, piece }.
 * Posted: live Post steps that are Published. Handed over: finished non-Post steps that are the
 * last live step of a piece with no live Post step.
 */
function tabPipeline(tab, f, scope) {
  const range = f.month ? monthRange(f.month) : null;
  const scoped = scope ? { contentPieceId: { $in: scope } } : { contentPieceId: { $ne: null } };
  let head;
  if (tab === 'posted') {
    head = [
      { $match: { ...scoped, stageKey: 'Post', status: 'Published', isSkipped: { $ne: true }, ...(range ? { $or: [{ postedAt: range }, { postedAt: null }] } : {}) } },
      { $sort: { contentPieceId: 1, stageOrder: 1 } },
      { $group: { _id: '$contentPieceId', postedAt: { $max: '$postedAt' }, publishedUrl: { $last: '$publishedUrl' }, stepId: { $last: '$_id' } } },
      ...lookupPiece,
      { $addFields: { date: { $ifNull: ['$postedAt', '$piece.publishedAt'] } } },
      ...(range ? [{ $match: { date: range } }] : []),
    ];
  } else {
    head = [
      { $match: { ...scoped, stageKey: { $ne: 'Post' }, status: { $in: FINISHED }, isSkipped: { $ne: true }, ...(range ? { approvedAt: range } : {}) } },
      {
        $lookup: {
          from: WorkItem.collection.name,
          let: { pieceId: '$contentPieceId' },
          as: 'live',
          pipeline: [
            { $match: { $expr: { $eq: ['$contentPieceId', '$$pieceId'] }, isSkipped: { $ne: true } } },
            { $project: { stageKey: 1, stageOrder: 1 } },
          ],
        },
      },
      {
        $match: {
          $expr: {
            $and: [
              { $not: [{ $in: ['Post', '$live.stageKey'] }] },
              { $eq: [{ $ifNull: ['$stageOrder', 0] }, { $max: { $map: { input: '$live', in: { $ifNull: ['$$this.stageOrder', 0] } } } }] },
            ],
          },
        },
      },
      { $sort: { contentPieceId: 1, _id: 1 } },
      { $group: { _id: '$contentPieceId', date: { $last: '$approvedAt' }, stepId: { $last: '$_id' } } },
      ...lookupPiece,
    ];
  }
  const match = {};
  if (f.calendar === NO_CALENDAR) match['piece.calendar'] = { $in: [null, ''] };
  else if (f.calendar) match['piece.calendar'] = f.calendar;
  if (f.q) match['piece.topic'] = { $regex: escapeRegex(f.q), $options: 'i' };
  return Object.keys(match).length ? [...head, { $match: match }] : head;
}

const onTimeOf = (date, postingDate) => {
  const done = dateKeyOf(date);
  const planned = dateKeyOf(postingDate);
  return !(done && planned && done > planned);
};

function listItem(row, tab, canEdit, workId = null) {
  const p = row.piece;
  const liveUrl = tab === 'posted' ? p.liveUrl || row.publishedUrl || '' : '';
  const calendar = p.calendar || '';
  return {
    id: String(p._id),
    title: p.topic || '',
    type: p.contentType || '',
    typeLabel: deliverableTypeLabel(p.contentType),
    calendar,
    calendarName: calendarNameOf(calendar),
    date: row.date || null,
    plannedDate: dateKeyOf(p.postingDate),
    onTime: onTimeOf(row.date, p.postingDate),
    liveUrl,
    platform: livePlatformOf(liveUrl),
    thumbnailUrl: youtubeThumbnailUrl(liveUrl),
    // Filled by cardExtrasOf: the card picture (a stored image, else the YouTube thumbnail) and
    // who posted or handed it over (name and photo only).
    coverUrl: youtubeThumbnailUrl(liveUrl),
    postedBy: null,
    canEditLiveLink: tab === 'posted' && canEdit,
    // "Open work": the Post step (posted) or the final step (handed over); a worker's own latest step.
    workId: workId || (row.stepId ? String(row.stepId) : null),
  };
}

const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;
/** A file this app stored (never a Drive or web link) that is an image. Returns its storage key. */
function storedImageKeyOf(file) {
  const key = storageKeyOf(file?.storageKey) || storageKeyOf(file?.url);
  if (!key) return null;
  return /^image\//i.test(String(file?.mime || '')) || IMAGE_EXT.test(key) ? key : null;
}

/** approvedOutputOf, in memory, from a step's versions (newest first). */
function approvedVersionOf(versions) {
  const approved = versions.find((v) => v.version > 0 && v.status === 'approved');
  if (approved) return approved;
  if (versions.some((v) => v.status === 'approved')) return null;
  return versions.find((v) => v.version > 0) || null;
}

/**
 * The card extras for a page of rows, in two queries whatever the page size:
 *   - postedBy: the owner of the row's step (the Post step, or the final step for handed-over
 *     work) as { name, avatarUrl }, names and photos only;
 *   - coverUrl: the first stored image of the approved Design version, then of the approved Edit
 *     version, then the YouTube thumbnail, else null. A worker gets a stored image only from a
 *     step whose output they may see (canSeeStepOutput: the same rule as opening the file), so a
 *     private file never reaches a role that could not open it. Values are storage keys; the
 *     response middleware (signFileUrls) turns them into signed URLs as for every other file.
 */
async function cardExtrasOf(rows, user) {
  const extras = new Map();
  if (!rows.length) return extras;
  const pieceIds = rows.map((r) => r.piece._id);
  const steps = await WorkItem.find({ contentPieceId: { $in: pieceIds } })
    .select('contentPieceId stageKey stageOrder status isSkipped ownerId')
    .populate('ownerId', 'name avatarUrl avatarStorageKey avatarStorageId')
    .sort({ stageOrder: 1 })
    .lean();
  const coverSteps = steps.filter((s) => !s.isSkipped && FINISHED.includes(s.status) && (s.stageKey === 'Design' || s.stageKey === 'Edit'));
  const versions = coverSteps.length
    ? await Submission.find({ workItemId: { $in: coverSteps.map((s) => s._id) } }).select('workItemId version status files').sort({ version: -1 }).lean()
    : [];
  const versionsByStep = new Map();
  for (const v of versions) {
    const k = String(v.workItemId);
    if (!versionsByStep.has(k)) versionsByStep.set(k, []);
    versionsByStep.get(k).push(v);
  }
  const own = isOwnScope(normalizeRole(user.role));
  const userId = userIdOf(user);
  const ownerIdOf = (s) => String(s.ownerId?._id || s.ownerId || '');
  for (const row of rows) {
    const pieceId = String(row.piece._id);
    const pieceSteps = steps.filter((s) => String(s.contentPieceId) === pieceId);
    const by = pieceSteps.find((s) => String(s._id) === String(row.stepId))?.ownerId;
    const postedBy = by && by.name ? { name: by.name, avatarUrl: avatarKeyOf(by) || null } : null;

    const orders = own ? pieceSteps.filter((s) => ownerIdOf(s) === userId).map((s) => s.stageOrder || 0) : [];
    const participation = { userId, latestOwnedOrder: orders.length ? Math.max(...orders) : null };
    let cover = null;
    for (const stage of ['Design', 'Edit']) {
      const step = coverSteps.find((s) => String(s.contentPieceId) === pieceId && s.stageKey === stage);
      if (!step) continue;
      if (own && !canSeeStepOutput({ ...step, ownerId: ownerIdOf(step) }, participation)) continue;
      const output = approvedVersionOf(versionsByStep.get(String(step._id)) || []);
      const key = (output?.files || []).map(storedImageKeyOf).find(Boolean);
      if (key) {
        cover = key;
        break;
      }
    }
    extras.set(pieceId, { postedBy, cover });
  }
  return extras;
}

/** listItem plus the card extras. */
const withExtras = (item, extras) => {
  const x = extras.get(item.id);
  return x ? { ...item, postedBy: x.postedBy, coverUrl: x.cover || item.thumbnailUrl } : item;
};

/** A worker's own latest step on each listed piece, in one query for the page. */
async function ownStepsOf(pieceIds, user) {
  if (!pieceIds.length) return new Map();
  const steps = await WorkItem.find({ contentPieceId: { $in: pieceIds }, ownerId: userIdOf(user) }).select('contentPieceId stageOrder').sort({ stageOrder: 1 }).lean();
  return new Map(steps.map((s) => [String(s.contentPieceId), String(s._id)]));
}

export async function listPublished(query, user) {
  const f = parsePublishedQuery(query);
  const role = normalizeRole(user.role);
  const canEdit = hasPermission(role, 'publish.edit_live_link');
  const scope = await scopeOf(user);
  const other = f.tab === 'posted' ? 'handed_over' : 'posted';
  const typeMatch = f.type ? [{ $match: { 'piece.contentType': f.type } }] : [];

  // The tab: its types (without the type filter), its page and total (with it). The other tab:
  // its total, by the same month, calendar and search (the type lists differ between tabs).
  const [[main], [otherCount]] = await Promise.all([
    WorkItem.aggregate([
      ...tabPipeline(f.tab, f, scope),
      {
        $facet: {
          types: [{ $group: { _id: '$piece.contentType', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }],
          total: [...typeMatch, { $count: 'n' }],
          items: [...typeMatch, { $sort: { date: -1, _id: -1 } }, { $skip: (f.page - 1) * f.limit }, { $limit: f.limit }],
        },
      },
    ]),
    WorkItem.aggregate([...tabPipeline(other, f, scope), { $count: 'n' }]),
  ]);

  const types = (main?.types || []).map((t) => ({ type: t._id || '', label: deliverableTypeLabel(t._id), count: t.count }));
  const total = main?.total?.[0]?.n || 0;
  const otherTotal = otherCount?.n || 0;
  const rows = main?.items || [];
  const [own, extras] = await Promise.all([scope ? ownStepsOf(rows.map((r) => r._id), user) : null, cardExtrasOf(rows, user)]);
  return {
    tab: f.tab,
    items: rows.map((row) => withExtras(listItem(row, f.tab, canEdit, own ? own.get(String(row._id)) || null : null), extras)),
    total,
    page: f.page,
    pages: Math.max(1, Math.ceil(total / f.limit)),
    limit: f.limit,
    counts: f.tab === 'posted' ? { posted: total, handedOver: otherTotal } : { posted: otherTotal, handedOver: total },
    // The tab's types with all filters (the summary line); `types` ignores the type filter (the Type list).
    typeBreakdown: f.type ? types.filter((t) => t.type === f.type) : types,
    types,
    filters: { tab: f.tab, month: f.month || 'all', calendar: f.calendar, type: f.type, q: f.q },
  };
}

const isReel = (piece) => piece.contentType === 'Reel';
/** Drive files have no shape of their own: a reel plays upright, a design shows as a post. */
const withAspect = (embed, piece) => (embed.kind === 'drive' ? { ...embed, aspect: isReel(piece) ? '9:16' : '4:5' } : embed);

/**
 * The approved final output (first Drive file) of a step, when the viewer may see it under the
 * Phase 3 rules: leadership always, a worker only for their own step or a step before their
 * furthest one. Null otherwise.
 */
async function finalOutputOf(step, piece, steps, user, role) {
  if (!step) return null;
  if (isOwnScope(role)) {
    const userId = userIdOf(user);
    const orders = steps.filter((s) => String(s.ownerId?._id || s.ownerId || '') === userId).map((s) => s.stageOrder || 0);
    if (!canSeeStepOutput(step, { userId, latestOwnedOrder: orders.length ? Math.max(...orders) : null })) return null;
  }
  const output = await approvedOutputOf(step);
  const file = outputItems(output).find((i) => i.kind === 'drive' && toEmbed(i.url).kind === 'drive');
  if (!file) return null;
  return { url: file.url, label: isReel(piece) ? 'Final video' : 'Final design', embed: withAspect(toEmbed(file.url), piece) };
}

/**
 * The side panel: everything on the card, plus caption and hashtags (Post step), the planned
 * publish date, credits (finished steps in order, with owner names), the preview (the live post
 * when it embeds, else the approved final output when allowed, else a link card), the final
 * output link when allowed, and how many times the live link was changed. 404 when the piece is
 * not posted or handed over, or is outside the viewer's scope.
 */
export async function getPublished(pieceId, user) {
  if (!mongoose.isValidObjectId(pieceId)) throw httpError(404, 'NOT_FOUND', 'Not found');
  const role = normalizeRole(user.role);
  const userId = userIdOf(user);
  const [piece, steps] = await Promise.all([
    ContentPiece.findById(pieceId).select(PIECE_PROJECT).lean(),
    WorkItem.find({ contentPieceId: pieceId })
      .select('stageKey stageOrder status isSkipped ownerId postedAt approvedAt publishedUrl postCaption postHashtags')
      .populate('ownerId', 'name')
      .sort({ stageOrder: 1 })
      .lean(),
  ]);
  if (!piece) throw httpError(404, 'NOT_FOUND', 'Not found');
  if (isOwnScope(role) && !steps.some((s) => String(s.ownerId?._id || s.ownerId || '') === userId)) throw httpError(404, 'NOT_FOUND', 'Not found');

  const live = steps.filter((s) => !s.isSkipped);
  const post = live.find((s) => s.stageKey === 'Post');
  const last = live[live.length - 1];
  let tab = null;
  let row = null;
  if (post && post.status === 'Published') {
    tab = 'posted';
    row = { piece, date: post.postedAt || piece.publishedAt || null, publishedUrl: post.publishedUrl, stepId: post._id };
  } else if (!post && last && FINISHED.includes(last.status)) {
    tab = 'handed_over';
    row = { piece, date: last.approvedAt || null, stepId: last._id };
  }
  if (!tab) throw httpError(404, 'NOT_FOUND', 'Not found');

  // "Open work": a worker opens their own latest step; others the Post step or the final step.
  const mine = steps.filter((s) => String(s.ownerId?._id || s.ownerId || '') === userId);
  const item = withExtras(
    listItem(row, tab, hasPermission(role, 'publish.edit_live_link'), isOwnScope(role) ? String(mine[mine.length - 1]?._id || '') : null),
    await cardExtrasOf([row], user),
  );
  // The final output: the Edit step for a reel and the Design step for a post (as before); the
  // last live step for handed-over work.
  const finalStep = tab === 'posted' ? live.find((s) => s.stageKey === (isReel(piece) ? 'Edit' : 'Design')) : last;
  const [finalOutput, liveLinkChanges] = await Promise.all([
    finalOutputOf(finalStep, piece, steps, user, role),
    tab === 'posted'
      ? ActivityEvent.countDocuments({ action: 'live_link.changed', entityId: { $in: [post._id, piece._id, String(post._id), String(piece._id)] } })
      : 0,
  ]);
  const liveEmbed = toEmbed(item.liveUrl);
  const preview =
    liveEmbed.kind !== 'link'
      ? { source: 'live', embed: withAspect(liveEmbed, piece) }
      : finalOutput
        ? { source: 'final', label: finalOutput.label, embed: finalOutput.embed }
        : { source: 'live', embed: liveEmbed };
  return {
    ...item,
    tab,
    caption: post?.postCaption || '',
    hashtags: post?.postHashtags || '',
    credits: live
      .filter((s) => FINISHED.includes(s.status))
      .map((s) => ({ step: s.stageKey, name: s.ownerId?.name || 'Unassigned' })),
    preview,
    finalOutput: finalOutput ? { url: finalOutput.url, label: finalOutput.label } : null,
    liveLinkChanges,
  };
}

/**
 * Edit live link (SM Manager and admin): correct a posted piece's live link. Same rule as
 * posting; updates the piece's liveUrl and its Post step's publishedUrl together, keeps the
 * posted date, and logs the old and new link on the Post step.
 */
export async function editLiveLink(pieceId, body, user) {
  const role = normalizeRole(user.role);
  if (!hasPermission(role, 'publish.edit_live_link')) {
    throw httpError(403, 'FORBIDDEN_ROLE', 'Only an SM Manager or an Admin can edit a live link.');
  }
  if (!mongoose.isValidObjectId(pieceId)) throw httpError(404, 'NOT_FOUND', 'Content piece not found');
  const next = typeof body?.liveUrl === 'string' ? body.liveUrl.trim() : '';
  const problem = livePostUrlError(next);
  if (problem) {
    const error = httpError(400, 'INVALID_LIVE_URL', problem);
    error.details = { field: 'liveUrl' };
    throw error;
  }
  const piece = await ContentPiece.findById(pieceId).select('liveUrl publishedAt topic').lean();
  if (!piece) throw httpError(404, 'NOT_FOUND', 'Content piece not found');
  const step = await WorkItem.findOne({ contentPieceId: piece._id, stageKey: 'Post' }).select('_id publishedUrl postedAt status').lean();
  if (!piece.publishedAt && !step?.postedAt) throw httpError(409, 'NOT_POSTED', 'This piece has not been posted yet. Mark the Post step as posted first.');
  const previous = piece.liveUrl || step?.publishedUrl || '';
  if (previous === next && (!step || step.publishedUrl === next)) return { liveUrl: next, changed: false };

  await ContentPiece.updateOne({ _id: piece._id }, { $set: { liveUrl: next } });
  if (step) await WorkItem.updateOne({ _id: step._id }, { $set: { publishedUrl: next } });
  await logActivity({
    entityType: step ? 'work_item' : 'content_piece',
    entityId: step ? step._id : piece._id,
    actor: user,
    action: 'live_link.changed',
    metadata: { contentPieceId: piece._id, topic: piece.topic, from: previous, to: next },
  });
  return { liveUrl: next, changed: true };
}
