import React from 'react';
import { pendingEditBadge, type PendingEditLike } from './types';

/**
 * An approved post's open request: "Edit waiting for approval", "Delete waiting for approval" or
 * "Edit changes requested". The same badge in the plan grid, the Plans tab and the Tracker.
 */
export const PendingEditBadge: React.FC<{ pendingEdit?: PendingEditLike | null; className?: string }> = ({ pendingEdit, className = '' }) => {
  const badge = pendingEditBadge({ pendingEdit });
  if (!badge) return null;
  return (
    <span className={`status-chip ${badge.tone} text-[11px] ${className}`} data-testid="pending-edit-badge">
      {badge.label}
    </span>
  );
};
