import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { stepRequiresLink } from '@mmp/shared';

/**
 * Shoot, Edit and Design steps can be submitted without a link: the calendar's approver verifies
 * the work in person (shared stepRequiresLink). These helpers keep the wording the same on every
 * screen: the owner's submit button, the approver's warning and the no-link text.
 */

export const NO_LINK_SUBMITTED_TEXT = 'Submitted without a link — verify in person';
export const NO_LINK_VERIFIED_TEXT = 'No link — verified in person';

const IN_PERSON_WARNINGS: Record<string, string> = {
  Shoot: 'Make sure the shot videos are verified manually by meeting the cinematographer directly.',
  Edit: 'Make sure the edited video is verified manually by meeting the editor directly.',
  Design: 'Make sure the designs are verified manually by meeting the designer directly.',
};

/** The owner's submit button: "Shoot done – Submit" (also after rework), or the link wording. */
export function submitButtonLabel(stageKey: string | null | undefined, rework = false): string {
  if (!stepRequiresLink(stageKey)) return `${stageKey} done – Submit`;
  return rework ? 'Resubmit link' : 'Submit link';
}

/** A link version sent with no link at all (nothing to open). */
export function isNoLinkVersion(sub: { kind?: string | null; fileUrl?: string | null; linkUrl?: string | null; files?: Array<{ url?: string | null }> | null } | null | undefined): boolean {
  if (!sub || sub.kind !== 'link') return false;
  const hasFile = Array.isArray(sub.files) && sub.files.some((f) => f && f.url);
  return !hasFile && !sub.fileUrl && !sub.linkUrl;
}

/** The approver's in-person warning for Shoot, Edit and Design (nothing for other steps). */
export const InPersonWarning: React.FC<{ stageKey?: string | null; className?: string }> = ({ stageKey, className = '' }) => {
  const text = IN_PERSON_WARNINGS[String(stageKey || '')];
  if (!text) return null;
  return (
    <p role="note" data-testid="in-person-warning" className={`flex items-start gap-2 rounded-ui-control status-tint status-waiting px-3 py-2 text-sm text-ui-ink ${className}`}>
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
};

/** The no-link note shown where a link would be. */
export const NoLinkNote: React.FC<{ text?: string; testId?: string }> = ({ text = NO_LINK_SUBMITTED_TEXT, testId = 'no-link-note' }) => (
  <p className="text-xs text-ui-muted italic" data-testid={testId}>
    {text}
  </p>
);
