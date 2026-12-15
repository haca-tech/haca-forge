import { shootDetailsSchema, shootDoneAtError, stepHasShootDetails } from '@mmp/shared';

/**
 * The Shoot details saved with a version (SC1): the OK shot codes and when the shoot was done
 * (default: now). Any other step refuses them. Display only: nothing that measures time, lateness
 * or performance reads shootDoneAt.
 */
export function shootDetailsFor(workItem, { okShotCodes, shootDoneAt } = {}, now = new Date()) {
  if (!stepHasShootDetails(workItem.stageKey)) {
    const field = okShotCodes !== undefined ? 'okShotCodes' : shootDoneAt !== undefined ? 'shootDoneAt' : null;
    if (field) throw refused('SHOOT_FIELDS_ONLY', 'OK shot codes and a shoot done time can be added to a Shoot step only.', field);
    return {};
  }
  const input = shootDetailsSchema.parse({ okShotCodes, shootDoneAt });
  if (input.shootDoneAt) {
    const problem = shootDoneAtError(input.shootDoneAt, workItem.startedAt, now);
    if (problem) throw refused('INVALID_SHOOT_DONE_AT', problem, 'shootDoneAt');
  }
  return { okShotCodes: input.okShotCodes || '', shootDoneAt: input.shootDoneAt ? new Date(input.shootDoneAt) : now };
}

function refused(code, message, field) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = code;
  error.details = { field };
  return error;
}
