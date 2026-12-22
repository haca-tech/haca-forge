import React, { useRef } from 'react';
import { Smartphone, X } from 'lucide-react';
import { useDialogFocus } from '../lib/useDialogFocus';

/** iPhone and iPad have no install dialog: these are the steps (profile menu, "Add to Home Screen"). */
export const InstallAppDialog: React.FC<{ iosSafari: boolean; onClose: () => void }> = ({ iosSafari, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onClose);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 ui-scrim">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-app-title"
        className="glass-modal w-full max-w-[min(24rem,94vw)] max-h-[85vh] overflow-y-auto p-5 space-y-4"
        data-testid="install-app-dialog"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-ui-ink shrink-0" aria-hidden="true" />
            <h2 id="install-app-title" className="text-base font-bold text-ui-ink">Add to Home Screen</h2>
          </div>
          <button type="button" onClick={onClose} className="ui-icon-btn h-11 w-11 shrink-0" aria-label="Close">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        {iosSafari ? (
          <ol className="list-decimal pl-5 space-y-2 text-sm text-ui-text">
            <li>Tap the Share button in Safari.</li>
            <li>Choose &ldquo;Add to Home Screen&rdquo;, then tap Add.</li>
          </ol>
        ) : (
          <p className="text-sm text-ui-text">Open this page in Safari to install.</p>
        )}
      </div>
    </div>
  );
};
