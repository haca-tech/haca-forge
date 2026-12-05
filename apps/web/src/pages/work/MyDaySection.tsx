import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CALENDAR_LIST, formatShortDate } from "@mmp/shared";
import {
  ArrowRight,
  CheckCircle2,
  Globe,
  Lock,
  Play,
  RotateCcw,
  Send,
  Star,
} from "lucide-react";
import { apiFetch } from "../../lib/api";
import { useSocket } from "../../hooks/useSocket";
import { submitButtonLabel } from "../../lib/stepLinks";

/**
 * My Work, top section (D3): the caller's own day on GET /api/dashboard/v2/me. Right now, My day,
 * To do next, Coming to me, Recent feedback and My week. Own due dates and own working time only:
 * no countdowns, no comparisons, nobody else's figures. The actions are My Work's own (passed in),
 * so starting and submitting work exactly as they do on the list below.
 */

export type MeState =
  | "not_started"
  | "in_progress"
  | "changes_requested"
  | "waiting_approval"
  | "blocked"
  | "paused"
  | "locked"
  | "done";
export type MeAction = "start" | "start_rework" | "submit";
export type MyDayKey =
  "due_today" | "overdue" | "changes_requested" | "waiting_approval";

export interface MeStep {
  stepId: string;
  workId: string;
  stage: string;
  topic: string;
  calendar: string;
  due: string | null;
  overdueDays: number;
  state: MeState;
  link: string;
}
export interface MeData {
  generatedAt?: string;
  today?: string;
  calendar?: string;
  rightNow?:
    | (MeStep & {
        startedAt: string | null;
        started: string | null;
        alsoInProgress: number;
      })
    | null;
  myDay?: {
    dueToday: number;
    overdue: number;
    changesRequested: number;
    waitingApproval: number;
  };
  toDoNext?: { items: Array<MeStep & { action: MeAction }>; total: number };
  comingToMe?: {
    items: Array<
      MeStep & {
        waitingOn: {
          stepId: string;
          stage: string;
          ownerName: string | null;
          due: string | null;
          done: boolean;
        } | null;
      }
    >;
    total: number;
  };
  recentFeedback?: Array<{
    stepId: string;
    workId: string | null;
    stage: string | null;
    topic: string;
    version: number;
    decision: "approved" | "changes_requested";
    at: string | null;
    date: string | null;
    by: string | null;
    rating: { score: number; tags: string[]; feedback: string } | null;
    comment: string | null;
    link: string;
  }>;
  myWeek?: {
    period: { start: string; end: string; label: string };
    completed: number;
    onTime: number;
    late: number;
    pending: number;
  };
}

export const TODO_SHOWN = 5;
const date = (key: string | null | undefined) =>
  key ? formatShortDate(key) : "";

/** "1h 20m", "45m", "2d 3h": own working time since the step was started. */
export function workingFor(
  startedAt: string | null | undefined,
  now: number = Date.now(),
): string {
  if (!startedAt) return "";
  const ms = now - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const mins = Math.floor(ms / 60000);
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${m}m`;
  return `${m}m`;
}

/** The submit button text, as on the list: "<Step> done – Submit", "Submit link", or "Mark as posted". */
export const submitLabel = (stage: string | null | undefined) =>
  stage === "Post" ? "Mark as posted" : submitButtonLabel(stage);

const ACTION_TEXT: Record<MeAction, string> = {
  start: "Start",
  start_rework: "Start rework",
  submit: "",
};

export interface MyDaySectionProps {
  /** Bumped by My Work after any action, so the section reloads with the list. */
  reloadKey: number;
  onStart: (step: MeStep) => void | Promise<void>;
  onStartRework: (step: MeStep) => void | Promise<void>;
  onSubmit: (step: MeStep) => void;
  onPickFilter: (key: MyDayKey) => void;
  onSeeAll: () => void;
}

const Card: React.FC<{
  title: string;
  testId: string;
  children: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}> = ({ title, testId, children, right, className = "" }) => (
  <section
    className={`glass-card p-4 sm:p-5 min-w-0 ${className}`}
    data-testid={testId}
    aria-label={title}
  >
    <div className="flex items-center justify-between gap-2 mb-3">
      <h2 className="text-base font-semibold text-ui-ink">{title}</h2>
      {right}
    </div>
    {children}
  </section>
);

const Empty: React.FC<{ text: string; testId: string }> = ({
  text,
  testId,
}) => (
  <p className="text-sm text-ui-muted py-2" data-testid={testId}>
    {text}
  </p>
);

const Stars: React.FC<{ score: number }> = ({ score }) => (
  <span
    className="inline-flex items-center gap-0.5"
    role="img"
    aria-label={`Rated ${score} of 5`}
    data-testid="me-feedback-stars"
  >
    {[1, 2, 3, 4, 5].map((n) => (
      <Star
        key={n}
        className={`w-3.5 h-3.5 ${n <= score ? "fill-current text-ui-ink" : "text-ui-muted/50"}`}
        aria-hidden="true"
      />
    ))}
  </span>
);

export const MyDaySection: React.FC<MyDaySectionProps> = ({
  reloadKey,
  onStart,
  onStartRework,
  onSubmit,
  onPickFilter,
  onSeeAll,
}) => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const calendarParam = params.get("calendar") || "all";
  const calendar =
    calendarParam === "all" ||
    CALENDAR_LIST.some((c) => c.key === calendarParam)
      ? calendarParam
      : "all";

  const [data, setData] = useState<MeData | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);

  // Keeps the last data on screen while it reloads; only the newest answer is used.
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const res = await apiFetch<{ data: MeData }>(
        `/api/dashboard/v2/me?calendar=${encodeURIComponent(calendar)}`,
      );
      if (mine !== seq.current) return;
      // An answer without the day's figures is not shown as zeros: it is an error, with Retry.
      if (!res?.data?.myDay) throw new Error("Unexpected response");
      setData(res.data);
      setFailed(false);
      setNow(Date.now());
    } catch {
      if (mine === seq.current) setFailed(true);
    }
  }, [calendar]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  const { on } = useSocket() as {
    on?: (
      event: string,
      cb: (...args: unknown[]) => void,
    ) => (() => void) | void;
  };
  useEffect(() => {
    if (typeof on !== "function") return undefined;
    const off = on("notification:new", () => void load());
    return typeof off === "function" ? off : undefined;
  }, [on, load]);

  // "working for" moves once a minute.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const setCalendar = (value: string) => {
    const next = new URLSearchParams(params);
    if (value === "all") next.delete("calendar");
    else next.set("calendar", value);
    setParams(next, { replace: true });
  };

  const run = async (step: MeStep, action: MeAction) => {
    if (action === "submit") return onSubmit(step);
    setBusy(step.stepId);
    try {
      await (action === "start" ? onStart(step) : onStartRework(step));
    } finally {
      setBusy(null);
    }
  };

  const loading = !data && !failed;
  const right = data?.rightNow || null;
  const day = data?.myDay;
  const todo = data?.toDoNext?.items || [];
  const todoTotal = data?.toDoNext?.total ?? todo.length;
  const coming = data?.comingToMe?.items || [];
  const comingTotal = data?.comingToMe?.total ?? coming.length;
  const feedback = (data?.recentFeedback || []).slice(0, 5);
  const week = data?.myWeek;

  const dayCards: Array<{
    key: MyDayKey;
    label: string;
    value: number | undefined;
  }> = [
    { key: "due_today", label: "Due today", value: day?.dueToday },
    { key: "overdue", label: "Overdue", value: day?.overdue },
    {
      key: "changes_requested",
      label: "Changes requested",
      value: day?.changesRequested,
    },
    {
      key: "waiting_approval",
      label: "Waiting approval",
      value: day?.waitingApproval,
    },
  ];

  return (
    <div className="space-y-4 min-w-0" data-testid="my-day">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-lg font-semibold text-ui-ink">Your day</h2>
        <label className="text-[13px] font-medium text-ui-muted space-y-1 min-w-0 w-full min-[420px]:w-auto">
          <span>Calendar</span>
          <select
            className="ui-select h-11 w-full min-[420px]:w-56"
            value={calendar}
            onChange={(e) => setCalendar(e.target.value)}
            data-testid="me-calendar"
          >
            <option value="all">All calendars</option>
            {CALENDAR_LIST.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {failed && !data ? (
        <div
          className="glass-card p-4 flex flex-wrap items-center justify-between gap-2"
          data-testid="me-error"
        >
          <span className="text-sm text-ui-text">
            Your day could not be loaded.
          </span>
          <button
            type="button"
            className="ui-btn ui-btn-secondary h-11 px-4"
            onClick={() => void load()}
            data-testid="me-retry"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        // First load: placeholders only (no labels or figures until the day is known).
        <div className="space-y-3" data-testid="me-loading" aria-busy="true" aria-label="Loading your day">
          <div className="h-24 rounded-ui-card bg-ui-line/40 animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-20 rounded-ui-card bg-ui-line/40 animate-pulse" />
            ))}
          </div>
          <div className="h-48 rounded-ui-card bg-ui-line/40 animate-pulse" />
        </div>
      ) : (
        <>
          {/* A. Right now */}
          <Card title="Right now" testId="me-right-now">
            {loading ? (
              <div className="h-16 rounded-xl bg-ui-line/40 animate-pulse" />
            ) : right ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                <div className="min-w-0">
                  <p
                    className="text-sm font-semibold text-ui-ink break-words"
                    data-testid="me-right-now-title"
                  >
                    <span
                      className={`cal-dot cal-${right.calendar} inline-block mr-1.5 align-middle`}
                      aria-hidden="true"
                    />
                    {right.topic} · {right.stage}
                  </p>
                  <p className="text-[13px] text-ui-muted mt-0.5">
                    {right.startedAt && (
                      <span data-testid="me-working-for">
                        Working for {workingFor(right.startedAt, now)}
                      </span>
                    )}
                    {right.startedAt && right.due && (
                      <span aria-hidden="true"> · </span>
                    )}
                    {right.due && (
                      <span data-testid="me-right-now-due">
                        Due {date(right.due)}
                      </span>
                    )}
                  </p>
                  {right.alsoInProgress > 0 && (
                    <p className="text-xs text-ui-muted mt-0.5">
                      Also in progress: {right.alsoInProgress} more{" "}
                      {right.alsoInProgress === 1 ? "step" : "steps"} (in the
                      list below)
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary h-11 px-4"
                    onClick={() => navigate(right.link)}
                    data-testid="me-open"
                  >
                    Open
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className="ui-btn ui-btn-primary h-11 px-4"
                    onClick={() => onSubmit(right)}
                    data-testid="me-submit"
                  >
                    {right.stage === "Post" ? (
                      <Globe className="w-3.5 h-3.5" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {submitLabel(right.stage)}
                  </button>
                </div>
              </div>
            ) : (
              <Empty
                text="Nothing in progress. Pick your next step below."
                testId="me-right-now-empty"
              />
            )}
          </Card>

          {/* B. My day */}
          <div
            className="grid grid-cols-2 lg:grid-cols-4 gap-3"
            data-testid="me-my-day"
          >
            {dayCards.map((c) => (
              <button
                key={c.key}
                type="button"
                className="glass-card p-4 text-left min-h-[44px] hover:ring-1 hover:ring-ui-line focus-visible:ring-2 min-w-0"
                onClick={() => onPickFilter(c.key)}
                data-testid={`me-day-${c.key}`}
              >
                <span className="block text-[13px] font-medium text-ui-muted">
                  {c.label}
                </span>
                <span
                  className="block mt-1 text-[26px] leading-8 font-semibold text-ui-ink tabular-nums"
                  data-testid={`me-day-${c.key}-value`}
                >
                  {loading ? "–" : (c.value ?? 0)}
                </span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
            {/* C. To do next */}
            <Card
              title="To do next"
              testId="me-todo"
              right={
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary h-11 px-3 text-[13px]"
                  onClick={onSeeAll}
                  data-testid="me-todo-see-all"
                >
                  See all{todoTotal > TODO_SHOWN ? ` (${todoTotal})` : ""}
                </button>
              }
            >
              {loading ? (
                <div className="h-24 rounded-xl bg-ui-line/40 animate-pulse" />
              ) : todo.length === 0 ? (
                <Empty
                  text="Nothing to start or submit right now."
                  testId="me-todo-empty"
                />
              ) : (
                <ul className="divide-y divide-ui-line">
                  {todo.slice(0, TODO_SHOWN).map((t) => (
                    <li
                      key={t.stepId}
                      className="py-2.5 flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2 min-w-0"
                      data-testid="me-todo-item"
                      data-action={t.action}
                    >
                      <div className="min-w-0">
                        <Link
                          to={t.link}
                          className="inline-flex items-center min-h-[44px] text-sm font-semibold text-ui-ink hover:underline break-words"
                        >
                          {t.topic} · {t.stage}
                        </Link>
                        <p className="text-xs text-ui-muted mt-0.5">
                          {t.due ? `Due ${date(t.due)}` : "No due date"}
                          {t.overdueDays > 0 && (
                            <span className="status-chip status-blocked ml-1.5 text-[11px]">
                              Overdue
                            </span>
                          )}
                          {t.state === "changes_requested" && (
                            <span className="status-chip status-changes ml-1.5 text-[11px]">
                              Changes requested
                            </span>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="ui-btn ui-btn-primary h-11 px-4 shrink-0"
                        disabled={busy === t.stepId}
                        onClick={() => void run(t, t.action)}
                        data-testid="me-todo-action"
                      >
                        {t.action === "start" ? (
                          <Play className="w-3 h-3 fill-current" />
                        ) : t.action === "start_rework" ? (
                          <RotateCcw className="w-3 h-3" />
                        ) : (
                          <Send className="w-3 h-3" />
                        )}
                        {t.action === "submit"
                          ? submitLabel(t.stage)
                          : ACTION_TEXT[t.action]}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {/* D. Coming to me (hidden when empty) */}
            {coming.length > 0 && (
              <Card
                title="Coming to me"
                testId="me-coming"
                right={
                  comingTotal > coming.length ? (
                    <span className="text-xs text-ui-muted">
                      {coming.length} of {comingTotal}
                    </span>
                  ) : undefined
                }
              >
                <ul className="divide-y divide-ui-line">
                  {coming.map((c) => (
                    <li
                      key={c.stepId}
                      className="py-2.5 min-w-0"
                      data-testid="me-coming-item"
                    >
                      <Link
                        to={c.link}
                        className="flex items-start gap-2 min-h-[44px] text-sm text-ui-text hover:underline min-w-0"
                      >
                        <Lock
                          className="w-3.5 h-3.5 mt-0.5 shrink-0 text-ui-muted"
                          aria-hidden="true"
                        />
                        <span className="break-words min-w-0">
                          <span className="font-semibold text-ui-ink">
                            {c.stage}
                          </span>{" "}
                          · {c.topic}
                          {c.waitingOn && (
                            <>
                              {" "}
                              · waiting for {c.waitingOn.stage}
                              {c.waitingOn.ownerName
                                ? ` (${c.waitingOn.ownerName})`
                                : ""}
                            </>
                          )}
                          {c.due && <> · my due {date(c.due)}</>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {/* E. Recent feedback */}
            <Card title="Recent feedback" testId="me-feedback">
              {loading ? (
                <div className="h-24 rounded-xl bg-ui-line/40 animate-pulse" />
              ) : feedback.length === 0 ? (
                <Empty
                  text="No decisions on your steps yet."
                  testId="me-feedback-empty"
                />
              ) : (
                <ul className="divide-y divide-ui-line">
                  {feedback.map((f) => (
                    <li key={`${f.stepId}-${f.version}`}>
                      <button
                        type="button"
                        className="w-full text-left py-2.5 min-h-[44px] min-w-0"
                        onClick={() => navigate(f.link)}
                        data-testid="me-feedback-item"
                        data-decision={f.decision}
                      >
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-sm font-semibold text-ui-ink break-words">
                            {f.topic}
                            {f.stage ? ` · ${f.stage}` : ""}
                          </span>
                          {f.decision === "approved" ? (
                            <span className="status-chip status-approved text-[11px]">
                              <CheckCircle2 className="w-3 h-3" /> Approved
                            </span>
                          ) : (
                            <span className="status-chip status-changes text-[11px]">
                              <RotateCcw className="w-3 h-3" /> Sent back
                            </span>
                          )}
                          {f.rating && <Stars score={f.rating.score} />}
                        </span>
                        {f.rating && f.rating.tags.length > 0 && (
                          <span className="flex flex-wrap gap-1 mt-1">
                            {f.rating.tags.map((tag) => (
                              <span
                                key={tag}
                                className="status-chip status-not-started text-[11px]"
                              >
                                {tag}
                              </span>
                            ))}
                          </span>
                        )}
                        {(f.rating?.feedback || f.comment) && (
                          <span
                            className="block text-[13px] text-ui-text mt-1 line-clamp-2 break-words"
                            data-testid="me-feedback-text"
                          >
                            {f.rating?.feedback || f.comment}
                          </span>
                        )}
                        <span className="block text-xs text-ui-muted mt-0.5">
                          {[f.by, date(f.date)].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {/* F. My week */}
            <Card
              title="My week"
              testId="me-week"
              right={
                <Link
                  to="/profile?tab=report"
                  className="ui-btn ui-btn-secondary h-11 px-3 text-[13px]"
                  data-testid="me-week-report"
                >
                  My report
                </Link>
              }
            >
              {week?.period?.label && (
                <p className="text-xs text-ui-muted -mt-2 mb-2">
                  {week.period.label}
                </p>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(
                  [
                    ["completed", "Completed", week?.completed],
                    ["on_time", "On time", week?.onTime],
                    ["late", "Late", week?.late],
                    ["pending", "Pending", week?.pending],
                  ] as const
                ).map(([key, label, value]) => (
                  <div key={key} className="min-w-0">
                    <span className="block text-[13px] font-medium text-ui-muted">
                      {label}
                    </span>
                    <span
                      className="block text-[22px] leading-7 font-semibold text-ui-ink tabular-nums"
                      data-testid={`me-week-${key}`}
                    >
                      {loading ? "–" : (value ?? 0)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
};
