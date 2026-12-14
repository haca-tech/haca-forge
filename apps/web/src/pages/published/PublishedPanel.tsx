import React, { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, Pencil, Play, X } from 'lucide-react';
import { formatShortDate } from '@mmp/shared';
import { apiFetch } from '../../lib/api';
import { useAccess } from '../../lib/access';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { DRIVE_NOTE, EmbedFrame, safeHref } from './EmbedFrame';
import { CalendarMark, NeutralChip, STEP_LABEL, Thumb, copyText, dateLine, type PublishedDetail } from './publishedKit';

/** The permissions the work page's API accepts (GET /api/work/:id), as on the Reports work panel. */
const OPEN_WORK = ['work.view_all', 'work.update.own', 'work.request'];

const CopyButton: React.FC<{ text: string; label: string; testId: string }> = ({ text, label, testId }) => {
  const [done, setDone] = useState<null | boolean>(null);
  return (
    <button
      type="button"
      className="ui-btn ui-btn-secondary h-11 gap-1.5 shrink-0"
      aria-label={label}
      data-testid={testId}
      onClick={async () => {
        setDone(await copyText(text));
        setTimeout(() => setDone(null), 2000);
      }}
    >
      {done ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
      <span aria-live="polite">{done === true ? 'Copied' : done === false ? 'Copy failed' : 'Copy'}</span>
    </button>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode; testId?: string }> = ({ title, children, testId }) => (
  <section className="space-y-1.5" aria-label={title} data-testid={testId}>
    <h3 className="text-xs font-semibold uppercase tracking-wide text-ui-muted">{title}</h3>
    {children}
  </section>
);

/**
 * Published item panel (?item=<id>): a link card at once, the live embed only when asked for
 * ("Load preview"; the link card stays if it does not load), the live link with Copy and Open
 * original, caption and hashtags with Copy, planned vs posted date, credits, the final output
 * when the viewer may see it, and Edit live link with the permission. Names only.
 */
export const PublishedPanel: React.FC<{ id: string; onClose: () => void; onEdit: (d: PublishedDetail) => void }> = ({ id, onClose, onEdit }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useDialogFocus(panelRef, true, onClose, { initialFocusRef: closeRef });
  const access = useAccess();
  const canOpen = OPEN_WORK.some((p) => access.can(p));
  const [loadPreview, setLoadPreview] = useState(false);
  const q = useQuery({
    queryKey: ['published-item', id],
    queryFn: async () => (await apiFetch<{ data: PublishedDetail }>(`/api/published/${encodeURIComponent(id)}`)).data,
    retry: false,
  });
  const d = q.data;
  const href = d ? safeHref(d.liveUrl) : null;
  const finalHref = d?.finalOutput ? safeHref(d.finalOutput.url) : null;
  const embeddable = Boolean(d && d.preview.embed.kind !== 'link');

  let body: React.ReactNode;
  if (q.isLoading) {
    body = (
      <div className="p-4 sm:p-5 space-y-3" role="status" aria-busy="true" aria-label="Loading" data-testid="panel-skeleton">
        <div className="animate-pulse rounded-ui-card bg-ui-ink/[0.06] aspect-[4/5] max-w-[320px] mx-auto" />
        <div className="animate-pulse rounded-2xl bg-ui-ink/[0.06] h-11" />
        <div className="animate-pulse rounded-2xl bg-ui-ink/[0.06] h-11" />
      </div>
    );
  } else if (q.isError || !d) {
    const notFound = /not found/i.test(String((q.error as Error | null)?.message || ''));
    body = (
      <div className="p-4 sm:p-5 space-y-3" role="alert" data-testid="panel-error">
        <p className="text-sm text-ui-text">{notFound ? 'This item is not available.' : 'Could not load this item.'}</p>
        {!notFound && (
          <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => q.refetch()}>
            Retry
          </button>
        )}
      </div>
    );
  } else {
    const line = dateLine(d, d.tab);
    body = (
      <div className="p-4 sm:p-5 space-y-5 min-w-0">
        <div className="space-y-2" data-testid="panel-preview">
          {loadPreview && embeddable ? (
            <EmbedFrame embed={d.preview.embed} caption={d.preview.label} liveUrl={d.liveUrl || d.finalOutput?.url || ''} title={d.title} />
          ) : (
            <>
              <Thumb item={d} size="panel" />
              {embeddable && (
                <div className="flex flex-col items-center gap-1">
                  <button type="button" className="ui-btn ui-btn-secondary h-11 gap-1.5" onClick={() => setLoadPreview(true)} data-testid="load-preview">
                    <Play className="w-4 h-4" aria-hidden="true" />
                    Load preview
                  </button>
                  <p className="text-xs text-ui-muted text-center">
                    {d.preview.source === 'final' ? `${d.preview.label}: ${d.preview.embed.label}` : d.preview.embed.label}
                    {d.preview.embed.kind === 'drive' ? ` · ${DRIVE_NOTE}` : ''}
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <NeutralChip>{d.typeLabel || d.type}</NeutralChip>
          <NeutralChip>
            <CalendarMark calendar={d.calendar} name={d.calendarName} />
          </NeutralChip>
        </div>

        <Section title="Dates" testId="panel-dates">
          <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-ui-muted">Planned</dt>
            <dd className="text-ui-ink">{d.plannedDate ? formatShortDate(d.plannedDate) : 'Not set'}</dd>
            <dt className="text-ui-muted">{d.tab === 'posted' ? 'Posted' : 'Handed over'}</dt>
            <dd className="text-ui-ink">
              {d.date ? formatShortDate(d.date) : 'Not recorded'} · <span className={line.late ? 'font-semibold text-[#8b2d2a]' : ''}>{line.late ? 'late' : 'on time'}</span>
            </dd>
          </dl>
        </Section>

        {d.tab === 'posted' && (
          <Section title="Live link" testId="panel-live-link">
            {d.liveUrl ? (
              <>
                <p className="text-sm text-ui-ink break-all">{d.liveUrl}</p>
                <div className="flex flex-wrap gap-2">
                  <CopyButton text={d.liveUrl} label="Copy live link" testId="copy-live-link" />
                  {href && (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn-primary h-11 gap-1.5" data-testid="panel-open-original">
                      Open original <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  )}
                </div>
                {d.liveLinkChanges > 0 && (
                  <p className="text-xs text-ui-muted" data-testid="panel-link-changes">
                    Live link changed {d.liveLinkChanges} {d.liveLinkChanges === 1 ? 'time' : 'times'}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-ui-muted">No live link saved.</p>
            )}
          </Section>
        )}

        {(d.caption || d.hashtags) && (
          <Section title="Caption" testId="panel-caption">
            {d.caption && <p className="text-sm text-ui-ink whitespace-pre-wrap break-words">{d.caption}</p>}
            {d.hashtags && <p className="text-sm text-ui-muted break-words">{d.hashtags}</p>}
            <CopyButton text={[d.caption, d.hashtags].filter(Boolean).join('\n\n')} label="Copy caption and hashtags" testId="copy-caption" />
          </Section>
        )}

        {d.finalOutput && finalHref && (
          <Section title="Final output" testId="panel-final-output">
            <a href={finalHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 min-h-[44px] text-sm font-semibold text-ui-ink underline underline-offset-2">
              {d.finalOutput.label} <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Section>
        )}

        {d.credits.length > 0 && (
          <Section title="Team" testId="panel-credits">
            <ul className="text-sm text-ui-text space-y-1" aria-label="Credits">
              {d.credits.map((c, i) => (
                <li key={i}>
                  <span className="text-ui-muted">{STEP_LABEL[c.step] || c.step}:</span> {c.name}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden ui-scrim" data-testid="published-panel">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="absolute inset-y-0 right-0 w-full sm:max-w-xl flex sm:pl-10 pointer-events-none">
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full ui-drawer sm:rounded-l-ui-panel overflow-hidden pointer-events-auto flex flex-col h-full">
          <div className="p-4 sm:p-5 border-b border-ui-line flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <p className="text-xs text-ui-muted font-medium">{d ? (d.tab === 'posted' ? 'Posted' : 'Handed over') : 'Published'}</p>
              <h2 id={titleId} className="text-lg font-extrabold text-ui-ink tracking-tight break-words" data-testid="panel-title">
                {d ? d.title : q.isError ? 'Not available' : 'Loading…'}
              </h2>
            </div>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="ui-icon-btn w-11 h-11 shrink-0" data-testid="panel-close">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden">{body}</div>
          {d && ((d.canEditLiveLink && d.tab === 'posted') || (canOpen && d.workId)) && (
            <div className="p-4 sm:p-5 border-t border-ui-line shrink-0 flex flex-wrap gap-2">
              {d.canEditLiveLink && d.tab === 'posted' && (
                <button type="button" className="ui-btn ui-btn-secondary h-11 gap-1.5" onClick={() => onEdit(d)} data-testid="panel-edit-live-link">
                  <Pencil className="w-4 h-4" aria-hidden="true" />
                  Edit live link
                </button>
              )}
              {canOpen && d.workId && (
                <Link to={`/work/${d.workId}`} className="ui-btn ui-btn-secondary h-11 gap-1.5" data-testid="panel-open-work">
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  Open work
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
