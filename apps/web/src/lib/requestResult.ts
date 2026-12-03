import { promptDialog, toast } from './uiFeedback';

/**
 * Changes to an approved post are edit requests the calendar's approver decides. Every API route
 * that can create one answers `{ editRequested: true, request }` when it did, and
 * `{ editRequested: false, ... }` when the change applied at once. Screens use these helpers so the
 * two outcomes never look the same: a request is an info message, an applied change a success.
 */

export const EDIT_REASON_MIN = 10;
export const REQUEST_SENT_TEXT = 'Sent to the approver for approval';

/** The response says a request was stored (nothing changed yet). */
export function wasRequested(data: unknown): boolean {
  return Boolean(data && typeof data === 'object' && (data as { editRequested?: unknown }).editRequested);
}

/** Info toast for a request, success toast (with what changed) otherwise. True when a request was sent. */
export function announceResult(data: unknown, successText: string): boolean {
  if (wasRequested(data)) {
    toast.info(`${REQUEST_SENT_TEXT}. Nothing changes until it is approved.`);
    return true;
  }
  toast.success(successText);
  return false;
}

/** Ask the reason for a change to an approved post (at least 10 characters). null when cancelled. */
export async function askEditReason(title: string): Promise<string | null> {
  const reason = await promptDialog({
    title,
    label: 'This post is approved, so the change goes to the approver. Reason (the approver reads it):',
    confirmLabel: 'Send for approval',
    required: true,
    validate: (v) => (v.trim().length < EDIT_REASON_MIN ? `Give a reason of at least ${EDIT_REASON_MIN} characters.` : null),
  });
  return reason === null ? null : reason.trim();
}
