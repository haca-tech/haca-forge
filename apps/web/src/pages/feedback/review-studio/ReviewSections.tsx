import React, { useId, useState } from 'react';
import { CalendarDays, Check, ChevronDown, CircleDot, Copy, ExternalLink, Info, Link2, User, X } from 'lucide-react';
import { formatShortDate, formatShortDateTime, submissionStatusLabel } from '@mmp/shared';
import { Avatar } from '../../../components/Avatar';
import {
  REVIEW_INFO_LINES,
  briefFirstLine,
  calendarName,
  domainOf,
  stepState,
  submittedWhen,
  type WorkflowStep,
} from './reviewModel';

/**
 * Review Studio sections (Phase RS): the page header, Project, Workflow and Submission cards, and
 * the timing line. Display only; every decision stays in ReviewPanel and the page.
 */

/** Standard card: white, a hairline border, a header row with a divider, then the body. */
export const cardClass = 'bg-white rounded-2xl border border-ui-line shadow-[0_1px_2px_rgba(15,23,42,0.05)]';
/** The grey inner panel holding label / value rows (as in the workflow nodes). */
export const panelClass = 'rounded-xl bg-ui-card border border-ui-line/60';
const labelClass = 'text-sm lg:text-xs font-medium text-ui-muted';

/** One label / value row inside an inner panel. */
export const FieldRow: React.FC<{ icon?: React.ReactNode; label: string; value: React.ReactNode; strong?: boolean }> = ({ icon, label, value, strong }) => (
  <div className="flex items-center justify-between gap-3 min-h-[28px]">
    <span className="flex items-center gap-1.5 text-sm text-ui-muted shrink-0">
      {icon}
      {label}
    </span>
    <span className={`text-sm text-right min-w-0 break-words ${strong ? 'font-semibold text-ui-ink' : 'text-ui-ink'}`}>{value}</span>
  </div>
);

/** A card with a heading. On the phone (collapsible) its body opens and closes. */
export const ReviewCard: React.FC<{
  title: string;
  right?: React.ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  testId?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}> = ({ title, right, collapsible = false, defaultOpen = true, testId, bodyClassName = 'p-4', children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const shown = !collapsible || open;
  return (
    <section className={cardClass} data-testid={testId} aria-label={title}>
      <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 min-h-[52px] py-2 ${shown ? 'border-b border-ui-line' : ''}`}>
        {collapsible ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((o) => !o)}
            className="flex items-center gap-2 min-h-[44px] text-left flex-1"
          >
            <h2 className="text-[15px] font-semibold text-ui-ink shrink-0">{title}</h2>
            <ChevronDown className={`w-4 h-4 text-ui-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        ) : (
          <h2 className="text-[15px] font-semibold text-ui-ink shrink-0">{title}</h2>
        )}
        {right}
      </div>
      {shown && (
        <div id={bodyId} className={`rounded-b-2xl ${bodyClassName}`}>
          {children}
        </div>
      )}
    </section>
  );
};

const chipClass = 'inline-flex items-center rounded-full bg-white border border-ui-line px-2.5 py-0.5 text-sm font-medium text-ui-ink';

/** Title (the project), then chips: type, calendar, the step under review, round. */
export const ReviewHeader: React.FC<{
  title: string;
  contentType?: string | null;
  calendar?: string | null;
  stepName?: string | null;
  round?: number | null;
  queueText?: string | null;
  actions?: React.ReactNode;
  /** One quiet line after the chips (read-only roles: who reviews this step). */
  note?: React.ReactNode;
}> = ({ title, contentType, calendar, stepName, round, queueText, actions, note }) => (
  <div className="space-y-2" data-testid="review-header">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <h1 className="text-2xl lg:text-[28px] leading-tight font-bold text-ui-ink break-words min-w-0">{title}</h1>
      {actions}
    </div>
    <div className="flex flex-wrap items-center gap-2" data-testid="review-chips">
      {contentType && <span className={chipClass}>{contentType}</span>}
      {calendar && <span className={chipClass}>{calendarName(calendar)}</span>}
      {stepName && <span className="status-chip status-waiting px-2.5 py-0.5 text-sm font-medium">Reviewing: {stepName}</span>}
      {round ? <span className={chipClass}>Round {round}</span> : null}
      {note}
    </div>
    {queueText && <p className="text-sm text-ui-muted lg:hidden">{queueText}</p>}
  </div>
);

/** Plan, Publish date, Planned by, Program / event (hidden when empty); then the brief. */
export const ProjectCard: React.FC<{
  planName?: string | null;
  plannedByName?: string | null;
  postingDate?: string | null;
  programOrEvent?: string | null;
  brief?: string | null;
  collapsible?: boolean;
}> = ({ planName, plannedByName, postingDate, programOrEvent, brief, collapsible }) => {
  const [fullBrief, setFullBrief] = useState(false);
  const first = briefFirstLine(brief);
  const hasMore = Boolean(brief && brief.trim() !== first);
  const facts: Array<[string, string]> = [
    ['Plan', planName || '—'],
    ['Publish date', postingDate ? formatShortDate(postingDate) : '—'],
    ['Planned by', plannedByName || '—'],
  ];
  if (programOrEvent && programOrEvent.trim()) facts.push(['Program / event', programOrEvent.trim()]);
  return (
    <ReviewCard title="Project" collapsible={collapsible} testId="review-project">
      <dl className={`${panelClass} p-3 grid grid-cols-2 gap-x-4 gap-y-3 ${facts.length === 4 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className={labelClass}>{label}</dt>
            <dd className="text-sm font-semibold text-ui-ink truncate" title={value}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 text-sm text-ui-text">
        {first ? (
          fullBrief ? (
            <div>
              <p className="whitespace-pre-wrap break-words" data-testid="full-brief">{brief}</p>
              <button type="button" onClick={() => setFullBrief(false)} className="mt-1 min-h-[44px] font-semibold text-ui-ink underline underline-offset-2">
                Show less
              </button>
            </div>
          ) : (
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="min-w-0 truncate max-w-full">
                <span className="font-semibold text-ui-ink">Brief:</span> {first}
              </span>
              {hasMore && (
                <button type="button" onClick={() => setFullBrief(true)} className="min-h-[44px] font-semibold text-ui-ink underline underline-offset-2">
                  Show full brief
                </button>
              )}
            </p>
          )
        ) : (
          <p className="text-ui-muted">No brief.</p>
        )}
      </div>
    </ReviewCard>
  );
};

/** A finished step's approved output, read-only. */
const OutputDialog: React.FC<{ step: WorkflowStep; onClose: () => void }> = ({ step, onClose }) => {
  const items = (step.approvedOutput?.items || []).filter((i) => i?.url);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center ui-scrim p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Approved ${step.stageKey}`}
        className="w-full sm:max-w-lg max-h-[85vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl p-5 space-y-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-ui-ink">
            Approved {step.stageKey}
            {step.approvedOutput?.version ? ` · Round ${step.approvedOutput.version}` : ''}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="ui-icon-btn">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        {items.length > 0 && (
          <ul className="space-y-2">
            {items.map((item, i) => (
              <li key={`${item.url}-${i}`}>
                <a href={item.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 min-h-[44px] text-sm font-semibold text-ui-ink underline underline-offset-2 break-all">
                  <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {item.name || domainOf(item.url || '') || item.url}
                </a>
              </li>
            ))}
          </ul>
        )}
        {step.approvedOutput?.text && <p className="text-sm text-ui-text whitespace-pre-wrap break-words">{step.approvedOutput.text}</p>}
        {!items.length && !step.approvedOutput?.text && <p className="text-sm text-ui-muted">Nothing to show for this output.</p>}
      </div>
    </div>
  );
};

/** The line between two workflow nodes: across on desktop, down on the phone, a dot at each end. */
const Connector: React.FC<{ layout: 'row' | 'list'; done: boolean }> = ({ layout, done }) => {
  const line = done ? 'bg-ui-ink' : 'bg-ui-muted/40';
  const dot = `w-2 h-2 rounded-full border-2 bg-white shrink-0 ${done ? 'border-ui-ink' : 'border-ui-muted/50'}`;
  return layout === 'row' ? (
    <div className="flex items-center self-center w-8 shrink-0" aria-hidden="true">
      <span className={dot} />
      <span className={`h-0.5 flex-1 ${line}`} />
      <span className={dot} />
    </div>
  ) : (
    <div className="flex flex-col items-center h-6 ml-[22px] w-2" aria-hidden="true">
      <span className={`w-0.5 flex-1 ${line}`} />
    </div>
  );
};

const dottedCanvas: React.CSSProperties = {
  backgroundImage: 'radial-gradient(rgba(39, 50, 71, 0.14) 1px, transparent 1px)',
  backgroundSize: '14px 14px',
};

/** Every step in order as a node: done (approved date, its output), under review (amber), not started. */
export const WorkflowCard: React.FC<{
  steps: WorkflowStep[];
  currentId: string;
  postingDate?: string | null;
  layout: 'row' | 'list';
  collapsible?: boolean;
}> = ({ steps, currentId, postingDate, layout, collapsible }) => {
  const [openOutput, setOpenOutput] = useState<WorkflowStep | null>(null);
  const shown = steps.filter((s) => !s.isSkipped);
  if (!shown.length) return null;
  const doneCount = shown.filter((s) => stepState(s, currentId) === 'done').length;
  return (
    <ReviewCard
      title="Workflow"
      collapsible={collapsible}
      testId="review-workflow"
      right={<span className="text-sm text-ui-muted">{doneCount} of {shown.length} done</span>}
      bodyClassName="p-4 bg-[#F7F8FB]"
    >
      <div style={dottedCanvas} className="-m-4 p-4 rounded-b-2xl overflow-x-auto">
        <ol className={layout === 'row' ? 'flex items-stretch min-w-max lg:min-w-0' : 'flex flex-col'}>
          {shown.map((step, i) => {
            const state = stepState(step, currentId);
            const previous = shown[i - 1];
            const isPost = step.stageKey === 'Post';
            let statusText = '';
            let dateLabel = '';
            let dateValue = '';
            if (state === 'done') {
              statusText = 'Approved';
              dateLabel = 'Approved';
              dateValue = step.approvedAt ? formatShortDate(step.approvedAt) : '—';
            } else if (state === 'review') {
              statusText = 'Waiting for your review';
              dateLabel = 'Due';
              dateValue = step.deadline ? formatShortDate(step.deadline) : '—';
            } else {
              statusText = state === 'active' ? 'In progress' : previous ? `Starts after ${previous.stageKey}` : 'Not started';
              dateLabel = isPost && postingDate ? 'Publish' : 'Due';
              dateValue = isPost && postingDate ? formatShortDate(postingDate) : step.deadline ? formatShortDate(step.deadline) : '—';
            }
            const nodeClass =
              state === 'review'
                ? 'border-[#c79a3e] ring-2 ring-[#c79a3e]/25'
                : 'border-ui-line';
            const headClass = state === 'review' ? 'status-tint status-waiting' : '';
            return (
              <React.Fragment key={step.id || i}>
                {i > 0 && <Connector layout={layout} done={stepState(shown[i - 1], currentId) === 'done'} />}
                <li
                  data-testid="workflow-step"
                  data-state={state}
                  aria-current={state === 'review' ? 'step' : undefined}
                  className={`bg-white rounded-xl border shadow-[0_1px_2px_rgba(15,23,42,0.06)] min-w-0 ${nodeClass} ${
                    layout === 'row' ? 'flex-1 basis-0 min-w-[180px]' : 'w-full'
                  }`}
                >
                  <div className={`flex items-center gap-2 px-3 min-h-[40px] border-b border-ui-line rounded-t-xl ${headClass}`}>
                    {state === 'done' ? (
                      <span className="w-5 h-5 rounded-full status-tint status-approved flex items-center justify-center shrink-0" aria-label="Done">
                        <Check className="w-3 h-3" aria-hidden="true" />
                      </span>
                    ) : (
                      <span
                        className={`w-6 h-6 lg:w-5 lg:h-5 rounded-full text-sm lg:text-[11px] font-bold flex items-center justify-center shrink-0 ${
                          state === 'review' ? 'bg-[#c79a3e] text-white' : 'bg-ui-line text-ui-muted'
                        }`}
                        aria-hidden="true"
                      >
                        {i + 1}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-ui-ink truncate">{step.stageKey}</span>
                  </div>
                  <div className="p-2">
                    <div className={`${panelClass} px-2.5 py-1.5`}>
                      <FieldRow icon={<User className="w-3.5 h-3.5" aria-hidden="true" />} label="Owner" value={step.ownerName || 'Unassigned'} />
                      <FieldRow icon={<CircleDot className="w-3.5 h-3.5" aria-hidden="true" />} label="Status" value={statusText} strong={state === 'review'} />
                      <FieldRow icon={<CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />} label={dateLabel} value={dateValue} />
                    </div>
                    {state === 'done' && step.approvedOutput && (
                      <button
                        type="button"
                        onClick={() => setOpenOutput(step)}
                        className="mt-1 w-full min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg text-sm font-semibold text-ui-ink hover:bg-ui-card"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        View approved {step.stageKey.toLowerCase()}
                      </button>
                    )}
                  </div>
                </li>
              </React.Fragment>
            );
          })}
        </ol>
      </div>
      {openOutput && <OutputDialog step={openOutput} onClose={() => setOpenOutput(null)} />}
    </ReviewCard>
  );
};

/** One link to open: icon, "<title or step> · <domain>", the URL, Open and Copy link. */
export const LinkCard: React.FC<{ url: string; label: string }> = ({ url, label }) => {
  const [copied, setCopied] = useState(false);
  const domain = domainOf(url);
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused: the URL is on screen to select.
    }
  };
  return (
    <div className={`${panelClass} p-3 flex flex-wrap items-center gap-3`} data-testid="review-link-card">
      <span className="w-10 h-10 rounded-lg bg-ui-inset border border-ui-line flex items-center justify-center shrink-0" aria-hidden="true">
        <Link2 className="w-5 h-5 text-ui-ink" />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm font-semibold text-ui-ink truncate">
          {label}
          {domain ? ` · ${domain}` : ''}
        </p>
        <p className="text-sm text-ui-muted truncate" title={url}>{url}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <a href={url} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn-primary h-11 gap-1.5">
          <ExternalLink className="w-4 h-4" aria-hidden="true" />
          Open
        </a>
        <button type="button" onClick={copy} className="ui-btn ui-btn-secondary h-11 gap-1.5">
          {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </div>
  );
};

export interface VersionOption {
  id: string;
  versionNumber: number;
  submittedAt?: string;
  status?: string;
}

/** Who sent it and when, the work itself (link card or viewer), the step's fields, the info line. */
export const SubmissionCard: React.FC<{
  round: number;
  versions: VersionOption[];
  activeVersionId: string;
  onSelectVersion: (id: string) => void;
  submitterName: string;
  submitterRole?: string | null;
  submitterAvatar?: string | null;
  submitterId?: string;
  submittedAt?: string | null;
  due?: string | null;
  stageKey?: string | null;
  okShotCodes?: string | null;
  shootDoneAt?: string | null;
  notes?: string | null;
  showInfoLine?: boolean;
  compare?: React.ReactNode;
  children: React.ReactNode;
}> = (p) => {
  const timing = submittedWhen(p.submittedAt, p.due);
  const fields: Array<[string, string]> = [];
  if (p.stageKey === 'Shoot') {
    if (p.okShotCodes) fields.push(['OK shot codes', p.okShotCodes]);
    if (p.shootDoneAt) fields.push(['Shoot done at', formatShortDateTime(p.shootDoneAt)]);
  }
  if (p.notes && p.notes.trim()) fields.push(['Notes from the submitter', p.notes.trim()]);
  const info = p.showInfoLine ? REVIEW_INFO_LINES[String(p.stageKey || '')] : '';
  const versionSelect =
    p.versions.length > 1 ? (
      <label className="flex items-center gap-2 text-sm text-ui-muted min-w-0 max-w-full">
        <span className="sr-only lg:not-sr-only">Earlier versions</span>
        <select
          aria-label="Earlier versions"
          value={p.activeVersionId}
          onChange={(e) => p.onSelectVersion(e.target.value)}
          className="ui-select h-11 text-base lg:text-sm min-w-0 max-w-full"
        >
          {p.versions.map((v) => (
            <option key={v.id} value={v.id}>
              Round {v.versionNumber}
              {v.submittedAt ? ` · ${formatShortDate(v.submittedAt)}` : ''}
              {v.status ? ` · ${submissionStatusLabel(v.status)}` : ''}
            </option>
          ))}
        </select>
      </label>
    ) : (
      <span className="text-sm text-ui-muted">Round {p.round} · only version</span>
    );
  return (
    <ReviewCard title="Submission" right={versionSelect} testId="review-submission">
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <Avatar url={p.submitterAvatar || null} name={p.submitterName} userId={p.submitterId} size="sm" />
          <div className="min-w-0">
            <p className="text-sm text-ui-ink" data-testid="review-submitter">
              Submitted by <span className="font-semibold">{p.submitterName}</span>
              {p.submitterRole ? ` · ${p.submitterRole}` : ''}
            </p>
            {p.submittedAt && (
              <p className="text-sm text-ui-muted" data-testid="review-submitted-at">
                {formatShortDateTime(p.submittedAt)}
                {timing ? ` · ${timing}` : ''}
              </p>
            )}
          </div>
          {p.compare && <div className="ml-auto">{p.compare}</div>}
        </div>

        {p.children}

        {fields.length > 0 && (
          <dl className={`${panelClass} p-3 grid grid-cols-1 sm:grid-cols-3 gap-3`} data-testid="review-step-fields">
            {fields.map(([label, value]) => (
              <div key={label} className={`min-w-0 ${label.startsWith('Notes') && fields.length < 3 ? 'sm:col-span-2' : ''}`}>
                <dt className={labelClass}>{label}</dt>
                <dd className="text-sm text-ui-ink whitespace-pre-wrap break-words">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        {info && (
          <p role="note" data-testid="review-info-line" className="flex items-start gap-2 rounded-ui-control status-tint status-in-progress px-3 py-2 text-sm">
            <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{info}</span>
          </p>
        )}
      </div>
    </ReviewCard>
  );
};

/** The quiet grey timing line (display only). */
export const TimingLine: React.FC<{ text: string }> = ({ text }) =>
  text ? (
    <p className="text-sm text-ui-muted px-1" data-testid="review-timing">
      {text}
    </p>
  ) : null;
