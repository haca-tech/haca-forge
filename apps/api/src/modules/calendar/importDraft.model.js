import mongoose from 'mongoose';

/**
 * A planner's working copy of plan rows not yet in the plan (docs/CALENDAR_PREPARATION.md): rows
 * uploaded or pasted, and rows typed into the grid that could not be saved yet. One per user per
 * calendar and month (plus the plan, when there is one). Each row is the grid cells as entered;
 * parsing, deadlines, owners and checks are worked out from them (the shared rules), so nothing
 * here can go stale. It lasts until its rows are saved into the plan or it is discarded.
 */
const importDraftRowSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    /** Grid cells as entered (strings, plus `<field>Id` owner picks, `typeExact`, `deadlines`). */
    cells: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Where it came from: 'upload', 'paste' or 'typed'. */
    origin: { type: String, default: 'typed' },
  },
  { _id: false }
);

const importDraftSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'Person', required: true },
    calendar: { type: String, required: true },
    month: { type: String, required: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'CalendarPlan', default: null },
    fileName: { type: String, default: '' },
    rows: { type: [importDraftRowSchema], default: [] },
    /** Raised on every save; a save based on an older version is refused (two tabs). */
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

importDraftSchema.index({ userId: 1, calendar: 1, month: 1 }, { unique: true });

export const ImportDraft = mongoose.models.ImportDraft || mongoose.model('ImportDraft', importDraftSchema);
