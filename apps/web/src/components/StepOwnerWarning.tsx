import React from 'react';
import { WORKER_JOB_ROLES, eligibleStepsFor, takesSteps, dataScopeOf } from '@mmp/shared';

/**
 * An Executive whose job role is not a worker job role can own no step (Script, Content, Shoot,
 * Design, Edit): the plan grid never offers them and auto-assign never picks them
 * (docs/CALENDAR_PREPARATION.md). True when that applies to this role and job role.
 */
export function cannotOwnSteps(role: string | null | undefined, jobRole: string | null | undefined): boolean {
  // A role that owns production steps and sees only its own work (the worker role, by its attributes).
  const user = { role: role || '' };
  return takesSteps(user) && dataScopeOf(user) === 'own' && eligibleStepsFor({ role, jobRole }).length === 0;
}

/** The warning shown when approving or inviting such a person; `acknowledged` lets the admin go on. */
export const StepOwnerWarning: React.FC<{
  jobRole: string | null | undefined;
  acknowledged: boolean;
  onAcknowledge: (v: boolean) => void;
  action: 'approve' | 'invite';
}> = ({ jobRole, acknowledged, onAcknowledge, action }) => (
  <div role="status" className="status-tint status-waiting rounded-ui-control px-3 py-2 text-[13px] space-y-2" data-testid="step-owner-warning">
    <p>
      <span className="font-semibold">This Executive can’t own any step.</span> With the job role {jobRole ? `“${jobRole}”` : '“none”'}, they won’t be offered in the
      plan grid or picked by auto-assign. Steps need one of: {WORKER_JOB_ROLES.join(', ')}.
    </p>
    <label className="flex items-center gap-2 font-medium">
      <input type="checkbox" className="w-4 h-4 accent-ui-ink" checked={acknowledged} onChange={(e) => onAcknowledge(e.target.checked)} />
      {action === 'approve' ? 'Approve anyway' : 'Invite anyway'}
    </label>
  </div>
);
