import { PLANNED_ROW_STATUSES, WORK_ITEM_STATUSES, dateKeyOf, isMonthKey, monthKeyInAppTz, monthPeriod, nextMonthKey, planMonthKey } from '@mmp/shared';
import { ContentPiece } from '../calendar/contentPiece.model.js';
import { CalendarPlan } from '../calendar/plan.model.js';
import { WorkItem } from '../workItems/model.js';

/**
 * Phase DM: the month a dashboard item belongs to, and the steps carried over from earlier months.
 * Read-only. An item's month is the IST month of its plan's periodStart (every plan kind); a row
 * with no plan uses the IST month of its posting (else publish) date; a row with neither counts
 * as the current month.
 */

const FINISHED = ['Approved', 'Published'];
const OPEN_STATUSES = WORK_ITEM_STATUSES.filter((st) => !FINISHED.includes(st));
const DAY = 86400000;

const idOf = (v) => String(v?._id || v || '');
const badRequest = (field, message) => Object.assign(new Error(message), { statusCode: 400, code: 'INVALID_PARAMS', details: { field } });

/** The current IST month. */
export const currentMonthKey = (now = new Date()) => monthKeyInAppTz(now);

/** month=YYYY-MM, default the current IST month; not later than next month. Anything else 400. */
export function parseMonth(query = {}, now = new Date()) {
  const current = currentMonthKey(now);
  if (query.month === undefined || query.month === '') return current;
  const month = String(query.month);
  if (!isMonthKey(month)) throw badRequest('month', 'month must be YYYY-MM.');
  if (month > nextMonthKey(current)) throw badRequest('month', 'month can be at most next month.');
  return month;
}

/** Same calendar rule as the dashboard: 'sm' also covers rows saved without a calendar. */
export const calendarQuery = (calendar) =>
  !calendar || calendar === 'all' ? null : calendar === 'sm' ? { $or: [{ calendar: 'sm' }, { calendar: null }, { calendar: { $exists: false } }] } : { calendar };

/** planId -> its month, for these pieces' plans (one query). */
export async function planMonthsOf(pieces) {
  const ids = [...new Set(pieces.map((p) => idOf(p.planId)).filter(Boolean))];
  if (!ids.length) return new Map();
  const plans = await CalendarPlan.find({ _id: { $in: ids } }).select('periodStart').lean();
  return new Map(plans.filter((p) => p.periodStart).map((p) => [idOf(p), planMonthKey(p.periodStart)]));
}

/** A piece's month; null when it has no plan and no posting or publish date. */
export function itemMonthOf(piece, planMonths) {
  const fromPlan = piece.planId ? planMonths.get(idOf(piece.planId)) : null;
  if (fromPlan) return fromPlan;
  const day = dateKeyOf(piece.postingDate) || dateKeyOf(piece.publishedAt);
  return day ? day.slice(0, 7) : null;
}

/** The pieces of this month (undated plan-less rows count as the current month). */
export async function piecesInMonth(pieces, month, now = new Date()) {
  const planMonths = await planMonthsOf(pieces);
  const current = currentMonthKey(now);
  return pieces.filter((p) => (itemMonthOf(p, planMonths) || current) === month);
}

const OPEN_STEP = {
  isSkipped: { $ne: true },
  $or: [{ status: { $in: OPEN_STATUSES } }, { status: { $nin: WORK_ITEM_STATUSES } }],
};

/**
 * The steps carried over into `month`: open, not skipped, on approved rows whose month is earlier.
 * The dashboard counts them and the Work list (?carriedOver=) lists exactly these ids.
 */
export async function carriedOverStepIds(month, { calendar = 'all' } = {}) {
  const pieceIds = (await WorkItem.distinct('contentPieceId', OPEN_STEP)).filter(Boolean);
  if (!pieceIds.length) return [];
  const and = [{ _id: { $in: pieceIds } }, { rowStatus: 'approved' }];
  const cal = calendarQuery(calendar);
  if (cal) and.push(cal);
  const pieces = await ContentPiece.find({ $and: and }).select('planId postingDate publishedAt').lean();
  const planMonths = await planMonthsOf(pieces);
  // Undated plan-less rows count as the current month, so they are never carried over.
  const earlier = pieces.filter((p) => {
    const m = itemMonthOf(p, planMonths);
    return m && m < month;
  });
  if (!earlier.length) return [];
  const steps = await WorkItem.find({ ...OPEN_STEP, contentPieceId: { $in: earlier.map((p) => p._id) } }).select('_id').lean();
  return steps.map((s) => s._id);
}

/**
 * How many rows are planned for this month (submitted, sent back or approved; the Reports rule), for the empty-month message: rows
 * of plans starting in the month, plus plan-less rows posted in it.
 */
export async function plannedRowCount(month, { calendar = 'all' } = {}) {
  const { periodStart, periodEnd } = monthPeriod(month);
  const plans = await CalendarPlan.find({ periodStart: { $gte: new Date(periodStart.getTime() - DAY), $lte: new Date(periodEnd.getTime() + DAY) } })
    .select('periodStart')
    .lean();
  const planIds = plans.filter((p) => planMonthKey(p.periodStart) === month).map((p) => p._id);
  const or = [{ planId: { $in: planIds } }, { planId: null, postingDate: { $gte: new Date(periodStart.getTime() - DAY), $lte: new Date(periodEnd.getTime() + DAY) } }];
  const and = [{ $or: or }, { rowStatus: { $in: [...PLANNED_ROW_STATUSES] } }];
  const cal = calendarQuery(calendar);
  if (cal) and.push(cal);
  const rows = await ContentPiece.find({ $and: and }).select('planId postingDate publishedAt').lean();
  // Plan-less rows: keep those whose IST posting day is in the month.
  return rows.filter((r) => r.planId || (dateKeyOf(r.postingDate) || '').slice(0, 7) === month).length;
}
