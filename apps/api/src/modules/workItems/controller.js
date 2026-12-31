import * as workItemService from './service.js';
import * as pauseService from './pause.service.js';
import * as helpService from './help.service.js';
import * as transitionService from './transition.service.js';
import { applyWorkItemViewerRules } from './viewerRules.js';
import { delayContext } from './delayReason.js';
import { ONE_STEP_PER_STAGE_INDEX } from './model.js';

/**
 * The one-step-per-stage index refused a write (code 11000 on that index only): a clear 409.
 * Any other duplicate error returns null and is handled as before (the general error handler).
 */
export function stepAlreadyExistsError(err, body = {}) {
  if (err?.code !== 11000) return null;
  const name = ONE_STEP_PER_STAGE_INDEX.options.name;
  // The server names the index in the message ("... index: one_step_per_stage dup key: ...").
  if (!new RegExp(`index: ${name}\\b`).test(String(err.errmsg || err.message || ''))) return null;
  const stage = err.keyValue?.stageKey || body?.stageKey || 'this';
  return Object.assign(new Error(`This work already has a ${stage} step.`), { statusCode: 409, code: 'STEP_ALREADY_EXISTS' });
}

export async function createWorkItem(req, res, next) {
  try {
    const item = await workItemService.createWorkItem(req.body, req.user);
    return res.status(201).json({
      success: true,
      message: 'Work item created successfully',
      data: item,
    });
  } catch (error) {
    next(stepAlreadyExistsError(error, req.body) || error);
  }
}

export async function listWorkItems(req, res, next) {
  try {
    const items = await workItemService.listWorkItems(req.query, req.user);
    // A paged request (page/limit) gets { data, meta }; otherwise the full list as before.
    return res.status(200).json(Array.isArray(items) ? { data: items } : items);
  } catch (error) {
    next(error);
  }
}

export async function getWorkItem(req, res, next) {
  try {
    const item = await workItemService.getWorkItemById(req.params.id, req.user);
    return res.status(200).json({ data: await applyWorkItemViewerRules(item, req.user) });
  } catch (error) {
    next(error);
  }
}

/** Runs before validation, so a blocked user learns nothing from validation errors. */
export async function guardWorkItemPatch(req, res, next) {
  try {
    await workItemService.assertCanPatchWorkItem(req.params.id, req.body, req.user);
    next();
  } catch (error) {
    next(error);
  }
}

export async function updateWorkItem(req, res, next) {
  try {
    const item = await workItemService.updateWorkItem(req.params.id, req.body, req.user);
    return res.status(200).json({
      success: true,
      message: 'Work item updated successfully',
      data: item,
    });
  } catch (error) {
    next(stepAlreadyExistsError(error, req.body) || error);
  }
}

export async function deleteWorkItem(req, res, next) {
  try {
    const result = await workItemService.deleteWorkItem(req.params.id, req.user);
    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function transitionWorkItem(req, res, next) {
  try {
    const item = await transitionService.transitionWorkItem(req.params.id, req.body, req.user);
    return res.status(200).json({
      success: true,
      message: `Status updated to ${item.status}`,
      data: item,
    });
  } catch (error) {
    next(error);
  }
}

export async function getMyWork(req, res, next) {
  try {
    const myWork = await workItemService.getMyWork(req.user);
    return res.status(200).json({ data: myWork });
  } catch (error) {
    next(error);
  }
}

export async function getCalendarWorkItems(req, res, next) {
  try {
    const items = await workItemService.getCalendarWorkItems(req.query, req.user);
    return res.status(200).json({ data: items });
  } catch (error) {
    next(error);
  }
}

export async function getTodoItems(req, res, next) {
  try {
    const todo = await workItemService.getTodoItems(req.user);
    return res.status(200).json({ data: todo });
  } catch (error) {
    next(error);
  }
}

export async function getDelayContext(req, res, next) {
  try {
    return res.status(200).json({ data: await delayContext(req.params.id, req.user) });
  } catch (error) {
    next(error);
  }
}

export async function getWorkItemActivities(req, res, next) {
  try {
    const activities = await workItemService.getWorkItemActivities(req.params.id, req.user);
    return res.status(200).json({ data: activities });
  } catch (error) {
    next(error);
  }
}

// Pause with lead approval
const wrap = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ data: await fn(req) });
  } catch (error) {
    next(error);
  }
};
export const requestPause = wrap((req) => pauseService.requestPause(req.params.id, req.body, req.user), 201);
export const cancelPauseRequest = wrap((req) => pauseService.cancelPauseRequest(req.params.id, req.user));
export const decidePauseRequest = wrap((req) => pauseService.decidePauseRequest(req.params.id, req.body, req.user));
export const resumeStep = wrap((req) => pauseService.resumeStep(req.params.id, req.user));
export const listPauseRequests = wrap((req) => pauseService.listPauseRequests(req.user));

// Help requests
export const listHelpRequests = wrap((req) => helpService.listHelpRequests(req.params.id, req.user));
export const createHelpRequest = wrap((req) => helpService.createHelpRequest(req.params.id, req.body, req.user), 201);
export const replyToHelpRequest = wrap((req) => helpService.replyToHelpRequest(req.params.id, req.params.helpId, req.body, req.user));
export const resolveHelpRequest = wrap((req) => helpService.resolveHelpRequest(req.params.id, req.params.helpId, req.user));
