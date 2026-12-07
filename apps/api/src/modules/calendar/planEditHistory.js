/**
 * Edit history of approved plan rows (display only): how many edit requests each row, plan and
 * month had, and the list of every request with its outcome. Read from the row history events
 * (rowHistory.js) and the plan's move events; counted by the one shared helper
 * (@mmp/shared planEdits), the same for monthly and individual plans. Nothing is stored here.
 */
import mongoose from 'mongoose';
import {
  PLAN_EDIT_MOVE_ACTIONS,
  PLAN_EDIT_ROW_ACTIONS,
  EMPTY_PLAN_EDIT_COUNTS,
  planEditCountsByRow,
  planEditRequests,
  planEditTotals,
  planMonthKey,
} from '@mmp/shared';
import { ActivityEvent } from '../activity/model.js';
import { CalendarPlan } from './plan.model.js';
import { ContentPiece } from './contentPiece.model.js';

/** Ids as stored in a Mixed field: an ObjectId or its string. */
function bothForms(ids) {
  const out = [];
  for (const id of ids) {
    const s = String(id);
    out.push(s);
    if (mongoose.isValidObjectId(s)) out.push(new mongoose.Types.ObjectId(s));
  }
  return out;
}

const CALENDAR_LABEL = (c) => String(c || '');

/** The edit and move events of these plans, as the shared helper reads them. */
export async function loadPlanEditEvents(planIds) {
  const ids = [...new Set((planIds || []).map(String))].filter(Boolean);
  if (!ids.length) return [];
  const forms = bothForms(ids);
  const events = await ActivityEvent.find({
    $or: [
      { entityType: 'content_piece', action: { $in: PLAN_EDIT_ROW_ACTIONS }, 'metadata.planId': { $in: forms } },
      { entityType: 'calendar_plan', action: { $in: PLAN_EDIT_MOVE_ACTIONS }, entityId: { $in: forms } },
    ],
  })
    .sort({ timestamp: 1 })
    .populate('actorId', 'name')
    .lean();
  return events.map((e) => {
    const move = e.entityType === 'calendar_plan';
    const m = e.metadata || {};
    return {
      action: e.action,
      at: e.timestamp,
      rowId: move ? null : String(e.entityId),
      planId: String(move ? e.entityId : m.planId || ''),
      topic: move ? '' : m.topic || '',
      kind: move ? 'move' : m.kind || 'edit',
      reason: m.reason || '',
      changes: move
        ? m.toCalendar
          ? [{ key: 'calendar', label: 'Calendar', from: CALENDAR_LABEL(m.fromCalendar), to: CALENDAR_LABEL(m.toCalendar) }]
          : []
        : Array.isArray(m.changes)
          ? m.changes
          : [],
      message: m.message || m.comment || '',
      by: e.actorId ? { id: String(e.actorId._id), name: e.actorId.name } : null,
    };
  });
}

/** Counts per row of these plans: Map(rowId -> counts). Rows with no request are not in it. */
export async function editCountsByRow(planIds) {
  return planEditCountsByRow(planEditRequests(await loadPlanEditEvents(planIds)));
}

export const rowEditCounts = (map, rowId) => map.get(String(rowId)) || { ...EMPTY_PLAN_EDIT_COUNTS };

/**
 * A plan's edit history: its totals and every request (newest first), each with the row's topic
 * as it is now (the topic at the time for a row since deleted).
 */
export async function planEditHistory(planId) {
  if (!mongoose.isValidObjectId(String(planId))) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }
  const plan = await CalendarPlan.findById(planId).select('_id title code kind calendar').lean();
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }
  const requests = planEditRequests(await loadPlanEditEvents([plan._id]));
  const rows = await ContentPiece.find({ planId: plan._id }).select('_id topic').lean();
  const topicNow = new Map(rows.map((r) => [String(r._id), r.topic]));
  for (const r of requests) {
    if (r.type === 'move') r.topic = plan.title || plan.code || 'This plan';
    else if (r.rowId && topicNow.has(r.rowId)) r.topic = topicNow.get(r.rowId);
  }
  return {
    planId: String(plan._id),
    planKind: plan.kind || 'monthly',
    totals: planEditTotals(requests),
    requests: [...requests].reverse(),
  };
}

/**
 * One calendar in one month: the counts over every plan (monthly and individual) of that calendar
 * whose period starts in that month (IST). The same counts as the plans' own totals, added up.
 */
export async function monthEditSummary(calendar = 'sm', month) {
  const calendarQuery = calendar === 'sm' ? { $or: [{ calendar: 'sm' }, { calendar: null }, { calendar: '' }, { calendar: { $exists: false } }] } : { calendar };
  const from = new Date(`${month}-01T00:00:00.000Z`);
  // A day of slack each side covers plans saved at local midnight; the month key decides.
  const plans = await CalendarPlan.find({
    ...calendarQuery,
    periodStart: { $gte: new Date(from.getTime() - 86400000), $lte: new Date(from.getTime() + 32 * 86400000) },
  })
    .select('_id periodStart')
    .lean();
  const ids = plans.filter((p) => planMonthKey(p.periodStart) === month).map((p) => p._id);
  const requests = planEditRequests(await loadPlanEditEvents(ids));
  return { calendar, month, plans: ids.length, ...planEditTotals(requests) };
}
