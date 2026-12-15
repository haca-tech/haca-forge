import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useDialogFocus } from '../lib/useDialogFocus';
import { useTopLayerKeys } from '../lib/uiFeedback';

/**
 * The one confirmation before a step is submitted, resubmitted or marked as posted (SC1). Every
 * submit button calls askSubmit with its own request in `run`; nothing is sent until the person
 * confirms, and it is sent once however often the button is pressed.
 */
export interface SubmitRequest {
  stageKey?: string | null;
  /** The step's title; its "- Stage" ending is left out. */
  title?: string | null;
  /** A link field exists, may stay empty, and is empty. */
  linkMissing?: boolean;
  /** A Shoot step with no OK shot codes. */
  codesMissing?: boolean;
  /** Moves the person to the link field (the confirmation is closed first). */
  onAddLink?: () => void;
  /** Sends the submission. Shows its own errors: the confirmation closes either way. */
  run: () => void | Promise<void>;
}

/** "Spring reel - Shoot" -> "Spring reel" (step titles are "<topic> - <stage>"). */
export function topicOfTitle(title?: string | null, stageKey?: string | null): string {
  const text = (title || '').trim();
  const stage = (stageKey || '').trim();
  if (!stage || !text.endsWith(stage)) return text;
  const topic = text.slice(0, -stage.length).replace(/\s+[-–—·]\s*$/, '');
  return topic.length < text.length - stage.length ? topic : text;
}

const SubmitConfirmDialog: React.FC<{ request: SubmitRequest; onClose: () => void }> = ({ request, onClose }) => {
  const { stageKey, title, linkMissing, codesMissing, onAddLink, run } = request;
  const ref = useRef<HTMLDivElement>(null);
  const sent = useRef(false);
  const [sending, setSending] = useState(false);
  const cancel = () => {
    if (!sent.current) onClose();
  };
  useDialogFocus(ref, true, cancel);
  useTopLayerKeys(ref, cancel);

  const confirm = async () => {
    if (sent.current) return;
    sent.current = true;
    setSending(true);
    try {
      await run();
    } finally {
      onClose();
    }
  };
  const addLink = () => {
    if (sent.current) return;
    onClose();
    // After the dialog is gone and has handed focus back to the button that opened it.
    setTimeout(() => onAddLink?.(), 0);
  };

  const topic = topicOfTitle(title, stageKey);
  const offerLink = Boolean(linkMissing && onAddLink);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 ui-scrim" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="submit-confirm-title"
        aria-describedby={linkMissing || codesMissing ? 'submit-confirm-warning' : undefined}
        data-testid="submit-confirm"
        className="glass-modal w-full max-w-md max-h-[92vh] overflow-y-auto p-5 space-y-4"
      >
        <h2 id="submit-confirm-title" className="text-base font-bold text-ui-ink break-words">
          Submit {stageKey || 'this step'}
          {topic ? ` for ${topic}` : ''}?
        </h2>
        {(linkMissing || codesMissing) && (
          <div id="submit-confirm-warning" data-testid="submit-confirm-warning" className="flex items-start gap-2 rounded-ui-control status-tint status-waiting px-3 py-2 text-sm text-ui-ink">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              {linkMissing && <p>No link added. Submit without a link?</p>}
              {codesMissing && <p>No OK shot codes entered.</p>}
            </div>
          </div>
        )}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" onClick={offerLink ? addLink : cancel} disabled={sending} className="ui-btn ui-btn-secondary h-11 w-full sm:w-auto">
            {offerLink ? 'Add link' : 'Cancel'}
          </button>
          <button type="button" onClick={confirm} disabled={sending} data-testid="submit-confirm-ok" className="ui-btn ui-btn-primary h-11 w-full sm:w-auto">
            {sending ? 'Submitting...' : codesMissing ? 'Proceed anyway' : linkMissing ? 'Proceed without link' : 'Submit'}
          </button>
        </div>
      </div>
    </div>
  );
};

/** `askSubmit(...)` opens the confirmation; render `submitConfirm` once in the component. */
export function useSubmitConfirm() {
  const [request, setRequest] = useState<SubmitRequest | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const askSubmit = useCallback((next: SubmitRequest) => setRequest(next), []);
  const close = useCallback(() => {
    if (mounted.current) setRequest(null);
  }, []);
  return { askSubmit, submitConfirm: request ? <SubmitConfirmDialog request={request} onClose={close} /> : null };
}
