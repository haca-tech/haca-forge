// Edit requests on approved plan rows, read back from the row history (display only).
//
// One helper for every screen and for both plan types (monthly and individual): the API and the
// browser count the same way. Each time the SM Manager sends a request (an edit, a delete, or a
// plan move) is one entry, with what happened to it: approved, sent back, withdrawn or still
// waiting. Sending a request again after it was sent back is a new entry; sending again while the
// first is still waiting replaces it.

export type PlanEditType = "edit" | "delete" | "move";
export type PlanEditOutcome = "approved" | "sent_back" | "withdrawn" | "pending";

export interface PlanEditChange {
  key: string;
  label: string;
  from: string;
  to: string;
}

/** One history event, as the API stores it (the "row." / "plan." prefix is optional). */
export interface PlanEditEvent {
  action: string;
  at: string | Date;
  /** The row the request is about (null for a plan move). */
  rowId?: string | null;
  planId?: string | null;
  topic?: string | null;
  kind?: string | null;
  reason?: string | null;
  changes?: PlanEditChange[] | null;
  /** The approver's comment when the request was sent back. */
  message?: string | null;
  by?: { id?: string | null; name?: string | null } | null;
}

export interface PlanEditRequest {
  id: string;
  rowId: string | null;
  planId: string | null;
  topic: string;
  type: PlanEditType;
  requestedAt: string;
  requestedBy: string;
  reason: string;
  /** Before → after, for edits and moves (a delete has none). */
  changes: PlanEditChange[];
  outcome: PlanEditOutcome;
  decidedAt: string | null;
  decidedBy: string;
  /** The approver's comment (sent back). */
  comment: string;
  /** Sent back, then withdrawn by the SM Manager instead of sent again. */
  withdrawnAt: string | null;
}

export interface PlanEditCounts {
  /** Edit requests approved (the row was changed). */
  editsApproved: number;
  /** Edit requests the approver sent back with a comment. */
  editsSentBack: number;
  /** Edit requests the SM Manager withdrew. */
  editsWithdrawn: number;
  /** A request (edit or delete) is waiting for the approver now. */
  editPending: boolean;
  /** How many requests (edit or delete) are waiting now. */
  pending: number;
  /** Delete requests sent, whatever happened to them. */
  deletesRequested: number;
}

export interface PlanEditTotals extends PlanEditCounts {
  /** Rows with at least one approved edit. */
  rowsEdited: number;
}

export const PLAN_EDIT_TYPE_LABELS: Record<PlanEditType, string> = { edit: "Edit", delete: "Delete", move: "Move" };
export const PLAN_EDIT_OUTCOME_LABELS: Record<PlanEditOutcome, string> = {
  approved: "Approved",
  sent_back: "Sent back",
  withdrawn: "Withdrawn",
  pending: "Pending",
};

/** The history actions that make up edit requests (rows) and move requests (plans). */
export const PLAN_EDIT_ROW_ACTIONS = [
  "row.edit_requested",
  "row.edit_resubmitted",
  "row.edit_changes_requested",
  "row.edit_approved",
  "row.edit_withdrawn",
] as const;
export const PLAN_EDIT_MOVE_ACTIONS = [
  "plan.move_requested",
  "plan.move_resubmitted",
  "plan.move_changes_requested",
  "plan.move_withdrawn",
  "plan.calendar_moved",
] as const;

type Step = "send" | "sent_back" | "approved" | "withdrawn";
const STEP_BY_ACTION: Record<string, Step> = {
  edit_requested: "send",
  edit_resubmitted: "send",
  edit_changes_requested: "sent_back",
  edit_approved: "approved",
  edit_withdrawn: "withdrawn",
  move_requested: "send",
  move_resubmitted: "send",
  move_changes_requested: "sent_back",
  move_withdrawn: "withdrawn",
  // A move with no request before it (a plan with no approved rows) is not a request: ignored below.
  calendar_moved: "approved",
};

const iso = (v: string | Date): string => {
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};

/**
 * The requests behind a list of history events (any order; rows and plans mixed), oldest first.
 * Events that are not part of an edit or move request are skipped.
 */
export function planEditRequests(events: PlanEditEvent[]): PlanEditRequest[] {
  const sorted = events
    .map((e, i) => ({ e, i, t: iso(e.at) }))
    .filter((x) => x.t)
    .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.i - b.i));
  const latest = new Map<string, PlanEditRequest>();
  const out: PlanEditRequest[] = [];
  for (const { e, t } of sorted) {
    const name = String(e.action || "").replace(/^(row|plan)\./, "");
    const step = STEP_BY_ACTION[name];
    if (!step) continue;
    const isMove = name.startsWith("move_") || name === "calendar_moved";
    const subject = isMove ? `move:${e.planId || ""}` : `row:${e.rowId || ""}`;
    const current = latest.get(subject);
    const who = e.by?.name ? String(e.by.name) : "";
    if (step === "send") {
      const type: PlanEditType = isMove ? "move" : e.kind === "delete" ? "delete" : "edit";
      const changes = Array.isArray(e.changes) ? e.changes.map((c) => ({ key: String(c.key), label: String(c.label), from: String(c.from ?? ""), to: String(c.to ?? "") })) : [];
      if (current && current.outcome === "pending") {
        // Sent again before the approver decided: the newer request replaces the waiting one.
        current.type = type;
        current.requestedAt = t;
        current.requestedBy = who || current.requestedBy;
        current.reason = String(e.reason || "");
        current.changes = changes;
        if (e.topic) current.topic = String(e.topic);
        continue;
      }
      const item: PlanEditRequest = {
        id: `${subject}:${out.length + 1}`,
        rowId: isMove ? null : e.rowId ? String(e.rowId) : null,
        planId: e.planId ? String(e.planId) : null,
        topic: String(e.topic || ""),
        type,
        requestedAt: t,
        requestedBy: who,
        reason: String(e.reason || ""),
        changes,
        outcome: "pending",
        decidedAt: null,
        decidedBy: "",
        comment: "",
        withdrawnAt: null,
      };
      latest.set(subject, item);
      out.push(item);
      continue;
    }
    if (!current) continue;
    if (step === "withdrawn") {
      if (current.outcome === "pending") {
        current.outcome = "withdrawn";
        current.decidedAt = t;
        current.decidedBy = who;
      } else if (current.outcome === "sent_back" && !current.withdrawnAt) {
        current.withdrawnAt = t;
      }
      continue;
    }
    if (current.outcome !== "pending") continue;
    current.outcome = step;
    current.decidedAt = t;
    current.decidedBy = who;
    if (step === "sent_back") current.comment = String(e.message || "");
  }
  return out;
}

/** Counts for a set of requests (one row, one plan, or a month): edits and deletes on rows. Moves are not counted. */
export function planEditCounts(requests: PlanEditRequest[]): PlanEditCounts {
  const edits = requests.filter((r) => r.type === "edit");
  const pending = requests.filter((r) => r.type !== "move" && r.outcome === "pending").length;
  return {
    editsApproved: edits.filter((r) => r.outcome === "approved").length,
    editsSentBack: edits.filter((r) => r.outcome === "sent_back").length,
    editsWithdrawn: edits.filter((r) => r.outcome === "withdrawn" || Boolean(r.withdrawnAt)).length,
    editPending: pending > 0,
    pending,
    deletesRequested: requests.filter((r) => r.type === "delete").length,
  };
}

/** A plan's totals: the counts over all its requests, and how many rows had an approved edit. */
export function planEditTotals(requests: PlanEditRequest[]): PlanEditTotals {
  const edited = new Set(requests.filter((r) => r.type === "edit" && r.outcome === "approved" && r.rowId).map((r) => r.rowId));
  return { ...planEditCounts(requests), rowsEdited: edited.size };
}

/** Counts per row id (rows with no request are not in the map). */
export function planEditCountsByRow(requests: PlanEditRequest[]): Map<string, PlanEditCounts> {
  const byRow = new Map<string, PlanEditRequest[]>();
  for (const r of requests) {
    if (!r.rowId) continue;
    if (!byRow.has(r.rowId)) byRow.set(r.rowId, []);
    byRow.get(r.rowId)!.push(r);
  }
  return new Map([...byRow].map(([id, list]) => [id, planEditCounts(list)]));
}

export const EMPTY_PLAN_EDIT_COUNTS: PlanEditCounts = { editsApproved: 0, editsSentBack: 0, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0 };

/** "Edited 2×": the badge text for a row's approved edits ('' when there are none). */
export function editedBadgeLabel(counts: Pick<PlanEditCounts, "editsApproved"> | null | undefined): string {
  const n = counts?.editsApproved || 0;
  return n > 0 ? `Edited ${n}×` : "";
}

/** "This month: 3 edits approved · 1 sent back · 2 pending". */
export function monthEditSummaryText(counts: Pick<PlanEditCounts, "editsApproved" | "editsSentBack" | "pending">): string {
  const a = counts.editsApproved;
  return `This month: ${a} ${a === 1 ? "edit" : "edits"} approved · ${counts.editsSentBack} sent back · ${counts.pending} pending`;
}
