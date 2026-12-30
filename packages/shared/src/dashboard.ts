/**
 * Dashboard Planned work helpers, pure and shared by the API and the web app:
 * - plannedWorkStatus: one planned work's status on the Planned work calendar;
 * - workTitleDisplay: how a work's title shows when the title is only a link.
 */
import { getPipelineForContent } from "./index";

export type PlannedWorkStatus = "done" | "in_progress" | "not_done";

export const PLANNED_WORK_STATUSES: readonly PlannedWorkStatus[] = ["done", "in_progress", "not_done"];

export const PLANNED_WORK_STATUS_LABEL: Record<PlannedWorkStatus, string> = {
  done: "Done",
  in_progress: "In progress",
  not_done: "Not done",
};

/** The step facts the status needs (a WorkItem or the reports engine's step input). */
export interface PlannedWorkStep {
  stageKey?: string | null;
  stageOrder?: number | null;
  status?: string | null;
  isSkipped?: boolean | null;
  startedAt?: unknown;
  submittedAt?: unknown;
  firstSubmittedAt?: unknown;
}

const FINISHED = new Set(["Approved", "Published"]);
const STARTED_STATUSES = new Set(["In Progress", "Feedback", "Pending", "Blocked", "Approved", "Published"]);

/**
 * A planned work's status. Skipped steps are ignored.
 * - done: its Post step is posted (Published); or, when it has no Post step, its last step is approved;
 * - in_progress: not done, and at least one step has started (started, handed in, in review, sent
 *   back, blocked or finished);
 * - not_done: nothing started (also a work with no steps yet, such as a row waiting for plan approval).
 */
export function plannedWorkStatus(steps: PlannedWorkStep[] | null | undefined): PlannedWorkStatus {
  const live = (steps || []).filter((s) => s && !s.isSkipped);
  if (live.length === 0) return "not_done";
  const post = live.find((s) => s.stageKey === "Post");
  if (post) {
    if (post.status === "Published") return "done";
  } else {
    const ordered = [...live].sort((a, b) => (a.stageOrder ?? 0) - (b.stageOrder ?? 0));
    const last = ordered[ordered.length - 1];
    if (FINISHED.has(String(last.status))) return "done";
  }
  const started = live.some((s) => Boolean(s.startedAt) || Boolean(s.submittedAt) || Boolean(s.firstSubmittedAt) || STARTED_STATUSES.has(String(s.status)));
  return started ? "in_progress" : "not_done";
}

/** A design work type (its steps run Content → Design → Post): shows "Untitled design" and the design icon. */
export function isDesignWorkType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  try {
    return getPipelineForContent({ contentType }).pipeline === "design";
  } catch {
    return false;
  }
}

const URL_ONLY = /^(?:https?:\/\/|www\.)\S+$/i;

export interface WorkTitleDisplay {
  /** The text to show. */
  title: string;
  /** True when the stored title is only a link (shown as "Untitled design" or "Untitled work"). */
  urlOnly: boolean;
  /** The link to open as "Open brief": http or https only; null otherwise. */
  briefUrl: string | null;
}

/**
 * How a work's title shows: a title that is only a link (for example a pasted Zoho link) reads
 * "Untitled design" (design types) or "Untitled work"; the link itself is offered as "Open brief"
 * when it is http or https. Display only: nothing is stored.
 */
export function workTitleDisplay(topic: string | null | undefined, contentType?: string | null): WorkTitleDisplay {
  const text = String(topic || "").trim();
  if (!URL_ONLY.test(text)) return { title: text, urlOnly: false, briefUrl: null };
  let briefUrl: string | null = null;
  try {
    const url = new URL(text);
    if (url.protocol === "http:" || url.protocol === "https:") briefUrl = url.href;
  } catch {
    briefUrl = null;
  }
  return { title: isDesignWorkType(contentType) ? "Untitled design" : "Untitled work", urlOnly: true, briefUrl };
}
