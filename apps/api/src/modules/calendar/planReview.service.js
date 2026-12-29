import mongoose from 'mongoose';
import { ROLE_LABELS, deciderRoleFor, getCalendarDefinition, getStepStatusLabel, istDateKey } from '@mmp/shared';
import { CalendarPlan } from './plan.model.js';
import { ContentPiece } from './contentPiece.model.js';
import { Person } from '../people/model.js';
import { loadGridRows } from './planGrid.service.js';
import { planReviewLink } from './reviewLink.js';
import { calendarOf, decisionBlock } from '../workItems/deciders.js';
import { hasPermission, isReadOnly } from '../../lib/roleAccess.js';

/**
 * H3 review mode: one plan's pending items (new rows, edit and delete requests on approved rows,
 * a move request), each with who asked, when, why, what changes and whether this person decides
 * it. Read only: the decisions use the existing routes (plan review, edit-request decision,
 * move-request decision). "Decides" is the same check those routes run (assertDecidesOn), so the
 * page never offers a button the server would refuse.
 */

const idOf = (v) => String(v?._id || v?.id || v?.userId || v || '');
const iso = (d) => (d ? new Date(d).toISOString() : null);

function fail(statusCode, code, message) {
  return Object.assign(new Error(message), { statusCode, code });
}

/** A step's state in plain words (from the grid's status: '' when the row has no steps yet). */
export function stepStateLabel(status) {
  if (!status) return 'Not created yet';
  if (status === 'Skipped') return 'Skipped';
  if (status === 'Locked') return 'Locked';
  if (status === 'Pending') return 'Waiting for approval';
  return getStepStatusLabel(status) || status;
}

export const HUB_LINK = '/feedback?tab=calendar_approvals';

export async function planReview(planId, user) {
  if (!hasPermission(user, 'calendar.view')) throw fail(403, 'FORBIDDEN_SCOPE', 'Team members cannot access calendar plans.');
  if (!mongoose.isValidObjectId(String(planId))) throw fail(404, 'NOT_FOUND', 'Calendar plan not found');
  const plan = await CalendarPlan.findById(planId).populate('createdById', 'name').lean();
  if (!plan) throw fail(404, 'NOT_FOUND', 'Calendar plan not found');

  const me = idOf(user);
  const cal = calendarOf(plan);
  const readOnly = isReadOnly(user);
  const deciderRole = ROLE_LABELS[deciderRoleFor(cal)];
  const blockFor = async (ownerId) =>
    readOnly ? 'READ_ONLY' : decisionBlock(user, cal, { permission: 'calendar.approve', roleCode: 'FORBIDDEN_APPROVAL', ownerId: ownerId ? idOf(ownerId) : undefined });
  const blockedText = (code) => {
    if (!code || code === 'READ_ONLY') return null;
    if (code === 'SELF_DECISION') return `You made this request, so only another ${deciderRole} can decide it.`;
    return `Only the ${deciderRole} can decide this.`;
  };

  const rows = await loadGridRows(plan._id, { withSteps: true });
  for (const r of rows) for (const s of r.steps) s.state = stepStateLabel(s.status);

  // Who submitted each waiting row, and when (the grid row has the ids only).
  const submitted = await ContentPiece.find({ planId: plan._id, rowStatus: 'submitted' })
    .select('submittedById createdById updatedAt')
    .populate('submittedById', 'name')
    .lean();
  const submittedBy = new Map(submitted.map((p) => [idOf(p), p]));

  const items = [];
  const pm = plan.pendingMove;
  if (pm?.status === 'pending') {
    const by = pm.requestedById ? await Person.findById(pm.requestedById).select('name').lean() : null;
    const code = await blockFor(pm.requestedById);
    items.push({
      key: 'move',
      kind: 'move',
      rowId: null,
      title: plan.title || plan.code || 'Plan',
      requestedBy: by?.name || null,
      requestedAt: iso(pm.requestedAt),
      reason: pm.reason || '',
      version: pm.version || 1,
      changes: [],
      move: {
        from: { calendar: cal, name: getCalendarDefinition(cal).name },
        to: { calendar: pm.calendar, name: getCalendarDefinition(pm.calendar).name },
      },
      canDecide: !code,
      blockedReason: blockedText(code),
    });
  }

  const planBlock = await blockFor(plan.createdById);
  for (const r of rows) {
    if (r.rowStatus === 'submitted') {
      const p = submittedBy.get(r.rowId);
      const own = idOf(p?.createdById) === me || idOf(p?.submittedById) === me;
      const code = planBlock || (own ? 'SELF_DECISION' : null);
      items.push({
        key: r.rowId,
        kind: 'new',
        rowId: r.rowId,
        title: r.topic || 'Untitled post',
        requestedBy: p?.submittedById?.name || plan.createdById?.name || null,
        requestedAt: iso(p?.updatedAt || plan.submittedAt),
        reason: 'Submitted for approval',
        version: null,
        changes: [],
        move: null,
        canDecide: !code,
        blockedReason: blockedText(code),
      });
    } else if (r.pendingEdit?.status === 'pending') {
      const pe = r.pendingEdit;
      const code = await blockFor(pe.requestedById);
      items.push({
        key: r.rowId,
        kind: pe.kind === 'delete' ? 'delete' : 'edit',
        rowId: r.rowId,
        title: r.topic || 'Untitled post',
        requestedBy: pe.requestedByName || null,
        requestedAt: iso(pe.requestedAt),
        reason: pe.reason || '',
        version: pe.version || 1,
        changes: pe.changes || [],
        move: null,
        canDecide: !code,
        blockedReason: blockedText(code),
      });
    }
  }

  return {
    plan: {
      id: idOf(plan),
      code: plan.code || '',
      title: plan.title || '',
      kind: plan.kind || 'monthly',
      calendar: cal,
      calendarName: getCalendarDefinition(cal).name,
      month: (istDateKey(plan.periodStart) || '').slice(0, 7),
      status: plan.status || '',
      requester: plan.createdById?.name || null,
      // Phase PR: when the plan was submitted (display only; null before its first submit).
      submittedAt: iso(plan.submittedAt),
      link: planReviewLink(plan),
    },
    viewer: { readOnly, deciderRole, canDecideAny: items.some((i) => i.canDecide) },
    items,
    rows,
    hubLink: HUB_LINK,
  };
}
