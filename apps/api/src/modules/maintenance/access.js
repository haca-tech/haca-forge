/**
 * TEMPORARY (duplicate workflow steps repair, see docs/PROGRESS.md). Remove after the repair.
 *
 * The admin role only: no permission key, so a custom role given every key still gets 403.
 */
import { normalizeRole } from '@mmp/shared';

export function requireAdminRole(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
  }
  if (normalizeRole(req.user.role) !== 'admin') {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only an admin can download this report.' } });
  }
  return next();
}
