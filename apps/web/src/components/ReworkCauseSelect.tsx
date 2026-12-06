import React from 'react';
import {
  CANONICAL_REVISION_ROOT_CAUSES,
  REWORK_CAUSE_GROUP_LABELS,
  reworkCauseGroupOf,
  type CanonicalRevisionRootCause,
  type ReworkCauseGroup,
} from '@mmp/shared';

/**
 * Rework tracking: the cause every "Request changes" names (the API answers 400
 * ROOT_CAUSE_REQUIRED without one). Nothing is chosen until the reviewer picks a cause, grouped
 * as reports show them: worker side, not worker side, other. Used by Review Studio, Work Detail
 * and the Shoot review.
 */
export type ReworkCauseValue = CanonicalRevisionRootCause | '';

const GROUPS: ReworkCauseGroup[] = ['worker_side', 'not_worker_side', 'other'];

export const isReworkCause = (v: unknown): v is CanonicalRevisionRootCause =>
  typeof v === 'string' && (CANONICAL_REVISION_ROOT_CAUSES as readonly string[]).includes(v);

export const REWORK_CAUSE_MISSING = 'Choose the cause of this change request.';

export const ReworkCauseSelect: React.FC<{
  id: string;
  value: ReworkCauseValue;
  onChange: (value: ReworkCauseValue) => void;
  disabled?: boolean;
  className?: string;
}> = ({ id, value, onChange, disabled, className = '' }) => (
  <div className={`flex flex-col gap-1 min-w-0 ${className}`}>
    <label htmlFor={id} className="text-xs text-ui-text font-medium">
      Cause <span className="text-ui-muted font-normal">(required)</span>
    </label>
    <select
      id={id}
      required
      aria-required="true"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(isReworkCause(e.target.value) ? e.target.value : '')}
      className="ui-select h-11 w-full sm:w-auto sm:min-w-[260px]"
      data-testid="rework-cause-select"
    >
      <option value="">Choose a cause</option>
      {GROUPS.map((group) => (
        <optgroup key={group} label={REWORK_CAUSE_GROUP_LABELS[group]}>
          {CANONICAL_REVISION_ROOT_CAUSES.filter((c) => reworkCauseGroupOf(c) === group).map((cause) => (
            <option key={cause} value={cause}>
              {cause}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  </div>
);
