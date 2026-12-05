import { canTakeSteps, hasPermission, isSuperuser } from '../../lib/roleAccess.js';

/**
 * Who may open Dashboard v2 (D1). Anyone else gets the same 404 as a route that does not exist.
 * - dashboardLeadership: analytics.team or report.view (admin, the heads, the leads, the SM
 *   Manager, the Viewer). The Executive: 404.
 * - dashboardSelf: a role that takes steps (the SM Manager, the Executive) or admin (who can own
 *   steps); the service returns only the caller's own data.
 */
const notFound = (res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });

export function dashboardLeadership(req, res, next) {
  if (hasPermission(req.user, 'analytics.team') || hasPermission(req.user, 'report.view')) return next();
  return notFound(res);
}

export function dashboardSelf(req, res, next) {
  if (canTakeSteps(req.user) || isSuperuser(req.user)) return next();
  return notFound(res);
}
