import mongoose from 'mongoose';
import { toStoredFile } from '../../lib/storage/keys.js';
import { trackChanges } from '../../lib/workChangeTracking.js';
import '../people/model.js';
import '../calendar/plan.model.js';
import '../calendar/contentPiece.model.js';
import {
  CALENDAR_KEYS,
  WORK_TYPES,
  WORK_ITEM_STATUSES,
  STORED_PRIORITIES,
  BLOCKER_REASONS,
  dateToIstDateKey,
  istDateKeyToDate,
  isPastDueDay,
  DELAY_REASONS,
} from '@mmp/shared';

const workItemSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Work item title is required'],
      trim: true,
      maxlength: 300,
    },
    workType: {
      type: String,
      enum: WORK_TYPES,
      required: [true, 'Work type is required'],
      index: true,
    },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: [true, 'Department is required'],
      index: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      default: null,
      index: true,
    },
    recommendedOwnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      default: null,
    },
    deadline: {
      type: Date,
      required: [true, 'Deadline is required'],
      index: true,
    },
    estimatedEffortHrs: {
      type: Number,
      default: 4,
      min: 0.5,
      max: 100,
    },
    status: {
      type: String,
      enum: WORK_ITEM_STATUSES,
      default: 'Not Started',
    },
    priority: {
      type: String,
      // Input accepts Normal and Urgent only (the API schema); older stored values stay valid.
      enum: STORED_PRIORITIES,
      default: 'Normal',
      index: true,
    },
    blockerReason: {
      type: String,
      enum: BLOCKER_REASONS,
      default: null,
    },
    blockerNote: {
      type: String,
      trim: true,
      default: '',
    },
    // Reopened earlier steps this step is paused for (Phase 6). Empty when not paused.
    pausedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'WorkItem' }],
    // Written by the poster when the Post step is marked posted (Phase 5d).
    postCaption: { type: String, default: '', trim: true },
    postHashtags: { type: String, default: '', trim: true },
    deliverableUrl: {
      type: String,
      trim: true,
      default: '',
      set: toStoredFile,
    },
    publishedUrl: {
      type: String,
      trim: true,
      default: '',
    },
    revisions: {
      type: Number,
      default: 0,
      min: 0,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    // Content Flow stage fields (Phase 3 delta)
    contentPieceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ContentPiece',
      default: null,
      index: true,
    },
    stageKey: {
      type: String,
      trim: true,
      default: null,
      index: true,
    },
    stageOrder: {
      type: Number,
      default: null,
    },
    reviewRequired: {
      type: Boolean,
      default: false,
    },
    assignedAt: {
      type: Date,
      default: Date.now,
    },
    unlockedAt: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    decisionAt: {
      type: Date,
      default: null,
    },
    changesRequestedAt: {
      type: Date,
      default: null,
    },
    resubmittedAt: {
      type: Date,
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    postedAt: {
      type: Date,
      default: null,
    },
    // Pause with lead approval: "requested" while a request waits, "paused" while an approved
    // pause runs (status stays In Progress; the open manual_pause interval stops work time).
    pauseState: {
      type: String,
      enum: ['requested', 'paused', null],
      default: null,
      index: true,
    },
    // Interval logs for non-working states (Blocked, Pending, paused, manual_pause)
    intervals: [
      {
        kind: {
          type: String,
          enum: ['blocked', 'pending', 'paused', 'manual_pause'],
          required: true,
        },
        startedAt: {
          type: Date,
          required: true,
          default: Date.now,
        },
        endedAt: {
          type: Date,
          default: null,
        },
        reason: {
          type: String,
          default: '',
        },
        note: {
          type: String,
          default: '',
        },
      },
    ],
    // Revision rounds history for individual work time tracking
    rounds: [
      {
        roundNumber: {
          type: Number,
          required: true,
        },
        startedAt: {
          type: Date,
          required: true,
          default: Date.now,
        },
        submittedAt: {
          type: Date,
          default: null,
        },
        decisionAt: {
          type: Date,
          default: null,
        },
        decision: {
          type: String,
          enum: ['approved', 'changes_requested', null],
          default: null,
        },
        intervals: [
          {
            kind: {
              type: String,
              enum: ['blocked', 'pending', 'paused', 'manual_pause'],
            },
            startedAt: Date,
            endedAt: Date,
            reason: String,
            note: String,
          },
        ],
      },
    ],
    isSkipped: {
      type: Boolean,
      default: false,
    },
    isLocked: {
      type: Boolean,
      default: false,
      index: true,
    },
    calendar: {
      type: String,
      enum: CALENDAR_KEYS,
      default: 'sm',
      index: true,
    },
    calendarPlanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CalendarPlan',
      default: null,
      index: true,
    },
    dueDate: {
      type: Date,
      default: null,
      index: true,
    },
    // Late submissions (delayReason.js): one entry per late version (or per post for a Post step).
    // Display only: never used in ratings, rankings or performance figures.
    delayReasons: {
      type: [
        {
          version: { type: Number, default: null },
          kind: { type: String, enum: ['submission', 'post'], default: 'submission' },
          category: { type: String, enum: DELAY_REASONS, required: true },
          note: { type: String, trim: true, required: true },
          daysLate: { type: Number, default: 0 },
          upstream: {
            // The previous step's delay { stageKey, ownerName, daysLate }, or { kind: 'arrived_late', daysLate }.
            type: new mongoose.Schema({ kind: String, stageKey: String, ownerName: String, daysLate: Number }, { _id: false }),
            default: null,
          },
          submittedById: { type: mongoose.Schema.Types.ObjectId, ref: 'Person', default: null },
          at: { type: Date, default: Date.now },
        },
      ],
      default: [],
      // Private by default: only the readers that show reasons select '+delayReasons'.
      select: false,
    },
    dueDateSource: {
      type: String,
      enum: ['auto', 'manual', null],
      default: null,
    },
    // Deliverable link fields
    contentLink: {
      type: String,
      trim: true,
      default: '',
    },
    assetsLink: {
      type: String,
      trim: true,
      default: '',
    },
    // Brief specs with synchronized links
    brief: {
      description: {
        type: String,
        trim: true,
        default: '',
      },
      contentLink: {
        type: String,
        trim: true,
        default: '',
      },
      assetsLink: {
        type: String,
        trim: true,
        default: '',
      },
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// One IST calendar date per step: `deadline` is the source of truth and `dueDate` always equals it
// (older readers use either). Both are stored as the IST day at 00:00 UTC (istDateKeyToDate).
workItemSchema.pre('validate', function (next) {
  if (this.deadline && (this.isModified('deadline') || !this.dueDate || String(this.dueDate) !== String(this.deadline))) {
    const key = dateToIstDateKey(this.deadline);
    if (key) {
      this.deadline = istDateKeyToDate(key);
      this.dueDate = this.deadline;
    }
  }
  next();
});

// Keep brief and top-level fields (description, contentLink, assetsLink) in sync
workItemSchema.pre('validate', function (next) {
  if (!this.brief) {
    this.brief = {
      description: this.description || '',
      contentLink: this.contentLink || '',
      assetsLink: this.assetsLink || '',
    };
  } else {
    if (this.brief.description && !this.description) {
      this.description = this.brief.description;
    } else if (this.description && !this.brief.description) {
      this.brief.description = this.description;
    }
    if (this.brief.contentLink && !this.contentLink) {
      this.contentLink = this.brief.contentLink;
    } else if (this.contentLink && !this.brief.contentLink) {
      this.brief.contentLink = this.contentLink;
    }
    if (this.brief.assetsLink && !this.assetsLink) {
      this.assetsLink = this.brief.assetsLink;
    } else if (this.assetsLink && !this.brief.assetsLink) {
      this.brief.assetsLink = this.assetsLink;
    }
  }
  next();
});

// Dynamic computed property: isOverdue
// Overdue is NEVER a stored state. It is dynamically evaluated based on deadline and terminal status.
workItemSchema.virtual('isOverdue').get(function () {
  if (!this.deadline) return false;
  if (this.status === 'Approved' || this.status === 'Published') return false;
  // Past its due day in IST: a step due today is not overdue at any hour of that day.
  return isPastDueDay(this.deadline);
});

// Compound performance indexes
workItemSchema.index({ status: 1 });
workItemSchema.index({ ownerId: 1, status: 1 });
workItemSchema.index({ departmentId: 1, status: 1 });
workItemSchema.index({ deadline: 1, status: 1 });
workItemSchema.index({ isBlocked: 1 });
workItemSchema.index({ 'blocker.dependencyOwnerId': 1 });
workItemSchema.index({ workType: 1, status: 1 });
workItemSchema.index({ departmentId: 1, status: 1, deadline: 1 });
workItemSchema.index({ contentPieceId: 1, stageOrder: 1 });
workItemSchema.index({ contentPieceId: 1, stageKey: 1 });
/**
 * One step per stage of a plan row (bug: duplicate workflow steps). PREPARED, NOT DECLARED: the
 * app builds every schema index on startup (autoIndex is on), and this build fails while a
 * database still holds duplicates. It is created by scripts/add-step-stage-index.js after the
 * repair; declare it here (workItemSchema.index(key, options)) only once every database has it.
 * Steps without a row (manual work items) are outside the filter. Skipped steps are documents and
 * count; deleted steps are gone (steps are never soft-deleted; there is no cancelled status).
 */
export const ONE_STEP_PER_STAGE_INDEX = Object.freeze({
  key: { contentPieceId: 1, stageKey: 1 },
  options: { name: 'one_step_per_stage', unique: true, partialFilterExpression: { contentPieceId: { $type: 'objectId' }, stageKey: { $type: 'string' } } },
});
// Phase PERF: the dashboard's "changed since yesterday" branch.
workItemSchema.index({ updatedAt: 1 });

// Phase PERF: live updates (work:changed) for the steps a write request changes.
trackChanges(workItemSchema, { stepModel: true });

export const WorkItem = mongoose.model('WorkItem', workItemSchema);
