import { todayKey } from '@mmp/shared';
import mongoose from 'mongoose';
import * as planService from './plan.service.js';
import * as workingCopyService from './workingCopy.service.js';
import * as rowChanges from './rowChanges.js';
import * as planGridService from './planGrid.service.js';
import * as editRequestService from './editRequest.service.js';
import { CALENDAR_LIST, isMonthKey } from '@mmp/shared';
import { monthEditSummary, planEditHistory } from './planEditHistory.js';

const CALENDAR_LIST_KEYS = CALENDAR_LIST.map((c) => c.id);

export async function getOwnerChoices(req, res, next) {
  try {
    const calendar = String(req.query.calendar || 'sm');
    if (!CALENDAR_LIST_KEYS.includes(calendar)) {
      return res.status(400).json({ error: { code: 'INVALID_CALENDAR', message: 'Unknown calendar.' } });
    }
    res.json({ success: true, data: await planGridService.ownerChoices(calendar) });
  } catch (err) {
    next(err);
  }
}

export async function getGrid(req, res, next) {
  try {
    const data = await planGridService.loadGrid(
      { calendar: req.query.calendar || 'sm', month: req.query.month, planId: req.query.planId },
      req.user
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function uploadGridFile(req, res, next) {
  try {
    const data = await planGridService.uploadGridFile(
      {
        buffer: req.file?.buffer,
        mimetype: req.file?.mimetype || '',
        calendar: req.body.calendar || 'sm',
        month: req.body.month,
        planId: req.body.planId || undefined,
        dryRun: req.body.dryRun === true || req.body.dryRun === 'true',
      },
      req.user
    );
    res.status(data.counts.saved > 0 ? 201 : 200).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function saveGridRows(req, res, next) {
  try {
    const data = await planGridService.saveGridRows(req.body || {}, req.user);
    // 201: rows saved; 202: only edit requests on approved rows (nothing applied yet).
    res.status(data.counts.saved > 0 ? 201 : data.counts.requested > 0 ? 202 : 200).json({ data });
  } catch (err) {
    next(err);
  }
}
import * as importService from './import.service.js';
import { autofillRowPlan } from './autofill.service.js';
import { validatePlanAndRows } from './validation.js';
import { ContentPiece } from './contentPiece.model.js';
import { CalendarPlan } from './plan.model.js';
import { planReview } from './planReview.service.js';

export async function listPlans(req, res, next) {
  try {
    const plans = await planService.listPlans(req.query, req.user);
    res.json({ data: plans });
  } catch (err) {
    next(err);
  }
}

export async function getPlan(req, res, next) {
  try {
    const plan = await planService.getPlanById(req.params.id, req.user);
    res.json({ data: plan });
  } catch (err) {
    next(err);
  }
}

export async function getPlanReview(req, res, next) {
  try {
    res.json({ data: await planReview(req.params.id, req.user) });
  } catch (err) {
    next(err);
  }
}

export async function createPlan(req, res, next) {
  try {
    const plan = await planService.createPlan(req.body, req.user);
    res.status(201).json({ data: plan });
  } catch (err) {
    next(err);
  }
}

export async function updatePlan(req, res, next) {
  try {
    const plan = await planService.updatePlan(req.params.id, req.body, req.user);
    res.json({ data: plan });
  } catch (err) {
    next(err);
  }
}

export async function deletePlan(req, res, next) {
  try {
    const result = await planService.deletePlan(req.params.id, req.user);
    res.json({ success: true, message: 'Plan deleted successfully', data: result });
  } catch (err) {
    next(err);
  }
}

export async function addRows(req, res, next) {
  try {
    const { rows } = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({
        error: { code: 'INVALID_INPUT', message: 'Array of rows is required.' },
      });
    }
    const plan = await planService.addRowsToPlan(req.params.id, rows, req.user);
    res.status(201).json({ data: plan });
  } catch (err) {
    next(err);
  }
}

export async function updateRow(req, res, next) {
  try {
    const row = await planService.updateRow(
      req.params.id,
      req.params.rowId,
      req.body,
      req.user
    );
    res.json({ data: row });
  } catch (err) {
    next(err);
  }
}

export async function deleteRow(req, res, next) {
  try {
    // An approved row: a delete request with a reason (body or ?reason=), decided by the approver.
    const reason = req.body?.reason ?? req.query?.reason;
    const plan = await planService.deleteRow(req.params.id, req.params.rowId, req.user, { reason });
    res.json({ data: plan, message: plan?.editRequested ? 'Delete request sent to the approver' : 'Row deleted successfully' });
  } catch (err) {
    next(err);
  }
}

export async function submitRow(req, res, next) {
  try {
    const plan = await planService.submitRow(
      req.params.id,
      req.params.rowId,
      req.user
    );
    res.json({ data: plan, message: 'Row submitted for review' });
  } catch (err) {
    next(err);
  }
}

export async function applyRowSuggestion(req, res, next) {
  try {
    const result = await rowChanges.applyRowSuggestion(req.params.id, req.params.rowId, req.user);
    res.json({ data: result, message: 'Suggestion applied. Resubmit the row when it is ready.' });
  } catch (err) {
    next(err);
  }
}

/** GET /edit-summary?calendar=&month=YYYY-MM: the month's edit counts for one calendar. */
export async function getEditSummary(req, res, next) {
  try {
    const calendar = String(req.query.calendar || 'sm');
    const month = String(req.query.month || '');
    if (!CALENDAR_LIST_KEYS.includes(calendar) || !isMonthKey(month)) {
      return res.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Send a calendar and a month (YYYY-MM).' } });
    }
    res.json({ data: await monthEditSummary(calendar, month) });
  } catch (err) {
    next(err);
  }
}

/** GET /:id/edit-history: every edit, delete and move request of a plan, with its outcome. */
export async function getEditHistory(req, res, next) {
  try {
    res.json({ data: await planEditHistory(req.params.id) });
  } catch (err) {
    next(err);
  }
}

export async function getRowHistory(req, res, next) {
  try {
    const history = await rowChanges.getRowHistory(req.params.id, req.params.rowId);
    res.json({ data: history });
  } catch (err) {
    next(err);
  }
}

export async function submitPlan(req, res, next) {
  try {
    const plan = await planService.submitPlan(req.params.id, req.user);
    res.json({ data: plan });
  } catch (err) {
    next(err);
  }
}

export async function reviewPlan(req, res, next) {
  try {
    const plan = await planService.reviewPlan(req.params.id, req.body, req.user);
    // Rows another approver decided first are reported, not lost: "2 approved, 1 already decided".
    const lost = plan.decision?.alreadyDecided || [];
    const message = lost.length
      ? `${plan.decision.summary}. ${lost.map((r) => `"${r.topic}"`).join(', ')} ${lost.length === 1 ? 'was' : 'were'} already decided by someone else.`
      : undefined;
    res.json({ data: plan, ...(message ? { message } : {}) });
  } catch (err) {
    next(err);
  }
}

export async function downloadTemplate(req, res, next) {
  try {
    const layout = req.query.layout === 'legacy' ? 'legacy' : 'grid';
    const buffer = await importService.generateExcelTemplate({ layout });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="haca-calendar-plan-template.xlsx"'
    );
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
}

export async function autofillRow(req, res, next) {
  try {
    const { type, postingDate, needsScript, needsShoot, needsContent, customStages, currentPlanRows } = req.body;
    const planId = req.params.id;
    let existingRows = currentPlanRows || [];
    if (planId && (!existingRows || existingRows.length === 0)) {
      existingRows = await ContentPiece.find({ planId }).lean();
    }
    const planDoc = planId && mongoose.isValidObjectId(planId) ? await CalendarPlan.findById(planId).select('calendar').lean() : null;
    const autofillData = await autofillRowPlan({
      calendar: planDoc?.calendar || req.body.calendar || 'sm',
      type,
      postingDate,
      needsScript,
      needsShoot,
      needsContent: needsContent !== false,
      customStages,
      currentPlanRows: existingRows,
    });
    res.json({ data: autofillData });
  } catch (err) {
    next(err);
  }
}

export async function validatePlan(req, res, next) {
  try {
    const planId = req.params.id;
    const plan = planId ? await CalendarPlan.findById(planId).lean() : req.body.plan;
    const rows = req.body.rows || (planId ? await ContentPiece.find({ planId }).lean() : []);
    const validation = await validatePlanAndRows({
      plan,
      rows,
      isSubmitting: Boolean(req.body.isSubmitting),
    });
    res.json({ data: validation });
  } catch (err) {
    next(err);
  }
}

export async function moveCalendar(req, res, next) {
  try {
    const { calendar, reason } = req.body;
    const plan = await planService.movePlanCalendar(req.params.id, calendar, req.user, { reason });
    res.json({ success: true, data: plan });
  } catch (err) {
    next(err);
  }
}

// ── Working copy (rows not yet in the plan) ────────────────────────────────
const wcParams = (req) => ({ calendar: String(req.query.calendar || req.body?.calendar || 'sm'), month: String(req.query.month || req.body?.month || '') });

export async function getWorkingCopy(req, res, next) {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ data: await workingCopyService.getWorkingCopy(wcParams(req), req.user) });
  } catch (err) {
    next(err);
  }
}

export async function putWorkingCopy(req, res, next) {
  try {
    const { planId, rows, baseVersion, fileName } = req.body || {};
    res.json({ data: await workingCopyService.putWorkingCopy({ ...wcParams(req), planId, rows, baseVersion, fileName }, req.user) });
  } catch (err) {
    next(err);
  }
}

export async function discardWorkingCopy(req, res, next) {
  try {
    res.json({ data: await workingCopyService.discardWorkingCopy(wcParams(req), req.user) });
  } catch (err) {
    next(err);
  }
}

export async function uploadToWorkingCopy(req, res, next) {
  try {
    const data = await workingCopyService.uploadToWorkingCopy(
      { ...wcParams(req), planId: req.body?.planId || null, buffer: req.file?.buffer, mimetype: req.file?.mimetype || '', fileName: req.file?.originalname || '' },
      req.user
    );
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function saveReadyRows(req, res, next) {
  try {
    const { planId, keys } = req.body || {};
    res.json({ data: await workingCopyService.saveReadyRows({ ...wcParams(req), planId, keys }, req.user) });
  } catch (err) {
    next(err);
  }
}

// ── Edit requests on approved rows, and plan move requests (editRequest.service.js) ──────────

export async function decideRowEdit(req, res, next) {
  try {
    res.json({ data: await editRequestService.decideRowEdit(req.params.id, req.params.rowId, req.body || {}, req.user) });
  } catch (err) {
    next(err);
  }
}

export async function withdrawRowEdit(req, res, next) {
  try {
    res.json({ data: await editRequestService.withdrawRowEdit(req.params.id, req.params.rowId, req.user) });
  } catch (err) {
    next(err);
  }
}

export async function decidePlanMove(req, res, next) {
  try {
    res.json({ data: await editRequestService.decidePlanMove(req.params.id, req.body || {}, req.user) });
  } catch (err) {
    next(err);
  }
}

export async function withdrawPlanMove(req, res, next) {
  try {
    res.json({ data: await editRequestService.withdrawPlanMove(req.params.id, req.user) });
  } catch (err) {
    next(err);
  }
}
