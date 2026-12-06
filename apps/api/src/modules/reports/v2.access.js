import { hasPermission, isOwnScope } from '../../lib/roleAccess.js';

/**
 * Who may open the reports engine (R1, /api/reports/v2):
 * - report.view roles: any calendar, any person (names only, never contact details);
 * - own-scope roles (the Executive): only their own report, person=<self> (the profile report in
 *   R4), and the detail of a work where they own a step (checked in the service); anything else
 *   answers the same 404 as a record that does not exist.
 * Sets req.reportAccess = { mode: 'full' | 'self', self, reviewText, coaching }: reviewText
 * (review.read_all) reads every rework note; coaching (team.profile.view) sees the needs-coaching
 * note on someone else's report.
 */
const idOf = (u) => String(u?._id || u?.id || u?.userId || '');
const notFound = (res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });

export function reportAccess(req, res, next) {
  const user = req.user;
  const self = idOf(user);
  if (hasPermission(user, 'report.view')) {
    req.reportAccess = { mode: 'full', self, reviewText: hasPermission(user, 'review.read_all'), coaching: hasPermission(user, 'team.profile.view') };
    return next();
  }
  if (isOwnScope(user) && self) {
    const isDetail = /^\/works\//.test(req.path || '');
    if (isDetail || String(req.query?.person || '') === self) {
      req.reportAccess = { mode: 'self', self, reviewText: false, coaching: false };
      return next();
    }
  }
  return notFound(res);
}
