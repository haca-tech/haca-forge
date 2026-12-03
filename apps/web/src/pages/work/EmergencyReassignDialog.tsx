import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { EDIT_REASON_MIN } from '../../lib/requestResult';

interface Choice {
  _id: string;
  name: string;
  workPreferences: string[];
}

interface Props {
  item: { _id: string; title: string; stageKey?: string | null; calendar?: string | null; ownerId?: { _id?: string } | string | null };
  onDone: () => void;
  onClose: () => void;
}

/**
 * Admin only: move a started step to another owner (someone left mid-task). The people offered
 * pass the owner rule for this step and calendar (the same list the plan offers); a reason is
 * required. The step goes back to Not Started for the new owner; earlier work stays in history.
 */
export const EmergencyReassignDialog: React.FC<Props> = ({ item, onDone, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onClose);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [ownerId, setOwnerId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const currentId = typeof item.ownerId === 'string' ? item.ownerId : item.ownerId?._id || '';

  useEffect(() => {
    let live = true;
    apiFetch<{ data: Choice[] }>(`/api/calendar-plans/owner-choices?calendar=${encodeURIComponent(item.calendar || 'sm')}`)
      .then((res) => {
        if (!live) return;
        const all = res?.data || [];
        setChoices(all.filter((p) => p._id !== currentId && (!item.stageKey || p.workPreferences.includes(item.stageKey))));
      })
      .catch(() => live && setChoices([]));
    return () => {
      live = false;
    };
  }, [item.calendar, item.stageKey, currentId]);

  const submit = async () => {
    if (!ownerId) return setError('Choose the new owner.');
    if (reason.trim().length < EDIT_REASON_MIN) return setError(`Give a reason of at least ${EDIT_REASON_MIN} characters.`);
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/work-items/${item._id}/emergency-reassign`, { method: 'POST', body: JSON.stringify({ newOwnerId: ownerId, reason: reason.trim() }) });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reassign the step.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 ui-scrim">
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="emergency-title" className="glass-modal w-full max-w-md p-5 space-y-4">
        <h2 id="emergency-title" className="text-base font-bold text-ui-ink">Emergency reassign</h2>
        <p className="text-sm text-ui-text">
          "{item.title}" has started. It goes to the new owner as Not Started, and their time starts when they press Start. Earlier work, versions and comments stay in its history. The old and new owner, the SM Managers and the approvers are told.
        </p>
        <div className="space-y-1">
          <label htmlFor="emergency-owner" className="block text-xs font-semibold text-ui-text">New owner</label>
          <select id="emergency-owner" className="ui-select h-11 w-full" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} disabled={!choices}>
            <option value="">{choices ? (choices.length ? 'Choose a person' : 'Nobody else can own this step') : 'Loading…'}</option>
            {(choices || []).map((p) => (
              <option key={p._id} value={p._id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="emergency-reason" className="block text-xs font-semibold text-ui-text">Reason (kept in the history)</label>
          <textarea id="emergency-reason" className="ui-input ui-textarea w-full min-h-[72px]" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {error && <p role="alert" className="text-xs text-ui-ink status-tint status-changes rounded-ui-control px-2 py-1">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={onClose}>Cancel</button>
          <button type="button" className="ui-btn ui-btn-primary h-11" onClick={submit} disabled={busy}>{busy ? 'Working…' : 'Reassign now'}</button>
        </div>
      </div>
    </div>
  );
};
