import mongoose from 'mongoose';
import { toStoredFile } from '../../lib/storage/keys.js';
import { fileRefOf } from '../../lib/storage/fileRefs.js';
import crypto from 'crypto';
import {
  STEP_OUTPUT_KINDS,
  STAGE_KEYS,
  RATING_TAGS,
  COMMENT_ANCHOR_TYPES,
  REVISION_ROOT_CAUSES,
  OK_SHOT_CODES_MAX,
} from '@mmp/shared';

// ==========================================
// 1. Submission Schema
// ==========================================

const submissionFileSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true, set: toStoredFile },
    // For a file uploaded here: its storage key and unsigned Pull Zone address, for reference only
    // (docs/STORAGE.md). Filled from `url` on save (files are copied between drafts and versions);
    // empty for a Google Drive / Docs link.
    storageKey: { type: String, default: null, set: toStoredFile },
    cdnUrl: { type: String, default: null },
    size: { type: Number, default: 0 },
    duration: { type: Number, default: 0 },
    width: { type: Number, default: 0 },
    height: { type: Number, default: 0 },
    mime: { type: String, default: '' },
    name: { type: String, default: '' },
  },
  { _id: true }
);

// The key fields follow `url` whenever a file entry is saved (new, copied or edited).
submissionFileSchema.pre('validate', function syncFileRef() {
  if (!this.isNew && !this.isModified('url') && this.storageKey) return;
  const ref = fileRefOf(this.url);
  this.storageKey = ref.storageKey;
  this.cdnUrl = ref.cdnUrl;
});

const submissionSchema = new mongoose.Schema(
  {
    workItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkItem',
      required: true,
      index: true,
    },
    contentPieceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ContentPiece',
      index: true,
      default: null,
    },
    stageKey: {
      type: String,
      enum: STAGE_KEYS,
      index: true,
    },
    version: {
      type: Number,
      required: true,
      default: 0, // 0 = draft, 1..N = immutable submission versions
      index: true,
    },
    kind: {
      type: String,
      enum: STEP_OUTPUT_KINDS,
      required: true,
      index: true,
    },
    document: {
      json: { type: mongoose.Schema.Types.Mixed, default: null },
      htmlSnapshot: { type: String, default: '' },
      metadata: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    files: [submissionFileSchema],
    fileUrl: {
      type: String,
      default: '',
      trim: true,
      set: toStoredFile,
    },
    linkUrl: {
      type: String,
      default: '',
      trim: true,
      set: toStoredFile,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
    },
    // Shoot versions only (SC1, shootDetails.js); other steps have neither. Display only: never
    // read by timing, lateness, work-time or report code.
    okShotCodes: { type: String, trim: true, maxlength: OK_SHOT_CODES_MAX },
    shootDoneAt: { type: Date },
    submittedById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      index: true,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ['draft', 'submitted', 'approved', 'changes_requested'],
      default: 'draft',
      index: true,
    },
    reviewedById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    // Rework tracking: the one record of a "Request changes" decision on this version, saved in the
    // same atomic claim: its cause (required since the rework release), the reviewer's note and who
    // owned the step at that moment. Older decisions have none (reports show "Not recorded").
    changeRequest: {
      type: new mongoose.Schema(
        {
          rootCause: { type: String, enum: [...REVISION_ROOT_CAUSES, null], default: null },
          comment: { type: String, default: '' },
          ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Person', default: null },
        },
        { _id: false }
      ),
      default: null,
    },
    versionToken: {
      type: String,
      default: () => crypto.randomUUID(),
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

submissionSchema.index({ workItemId: 1, version: 1 }, { unique: true });
submissionSchema.index({ contentPieceId: 1, stageKey: 1 });
submissionSchema.index({ status: 1, submittedAt: 1 });

export const Submission =
  mongoose.models.Submission || mongoose.model('Submission', submissionSchema);

// ==========================================
// 2. SubmissionComment Schema
// ==========================================

const commentAnchorSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: COMMENT_ANCHOR_TYPES,
      required: true,
    },
    range: {
      from: { type: Number },
      to: { type: Number },
      text: { type: String },
    },
    seconds: { type: Number },
    x: { type: Number },
    y: { type: Number },
    page: { type: Number },
  },
  { _id: false }
);

const submissionCommentSchema = new mongoose.Schema(
  {
    submissionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Submission',
      required: true,
      index: true,
    },
    workItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkItem',
      required: true,
      index: true,
    },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      required: true,
      index: true,
    },
    anchor: {
      type: commentAnchorSchema,
      default: null,
    },
    text: {
      type: String,
      required: true,
      trim: true,
    },
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubmissionComment',
      default: null,
      index: true,
    },
    // Set on the comment that request-revision saves for its note. Optional: older comments
    // have none (no default is stored).
    kind: {
      type: String,
      enum: ['revision_request'],
    },
    resolved: {
      type: Boolean,
      default: false,
      index: true,
    },
    resolvedById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

submissionCommentSchema.index({ submissionId: 1, createdAt: 1 });
submissionCommentSchema.index({ workItemId: 1, resolved: 1 });

submissionCommentSchema
  .virtual('content')
  .get(function () {
    return this.text;
  })
  .set(function (val) {
    this.text = val;
  });

export const SubmissionComment =
  mongoose.models.SubmissionComment ||
  mongoose.model('SubmissionComment', submissionCommentSchema);

// ==========================================
// 3. Rating Schema
// ==========================================

const ratingEditLogSchema = new mongoose.Schema(
  {
    editedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      required: true,
    },
    editedAt: {
      type: Date,
      default: Date.now,
    },
    oldScore: { type: Number },
    newScore: { type: Number },
    oldFeedback: { type: String },
    newFeedback: { type: String },
    oldTags: [{ type: String }],
    newTags: [{ type: String }],
    reason: { type: String, required: true },
  },
  { _id: false }
);

const ratingSchema = new mongoose.Schema(
  {
    submissionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Submission',
      required: true,
      unique: true,
      index: true,
    },
    workItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkItem',
      required: true,
      index: true,
    },
    contentPieceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ContentPiece',
      default: null,
      index: true,
    },
    stageKey: {
      type: String,
      enum: STAGE_KEYS,
      required: true,
      index: true,
    },
    workerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      required: true,
      index: true,
    },
    raterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      required: true,
      index: true,
    },
    score: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    feedback: {
      type: String,
      default: '',
      trim: true,
    },
    tags: [
      {
        type: String,
        enum: RATING_TAGS,
      },
    ],
    seenAt: {
      type: Date,
      default: null,
      index: true,
    },
    editedLog: [ratingEditLogSchema],
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

ratingSchema.index({ workerId: 1, createdAt: -1 });
ratingSchema.index({ raterId: 1, createdAt: -1 });
ratingSchema.index({ stageKey: 1, score: 1 });

export const Rating =
  mongoose.models.Rating || mongoose.model('Rating', ratingSchema);

// ==========================================
// 4. EditorLock Schema (Single-Editor Heartbeat Lock)
// ==========================================

const editorLockSchema = new mongoose.Schema(
  {
    workItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkItem',
      required: true,
      unique: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Person',
      required: true,
    },
    userName: {
      type: String,
      required: true,
      trim: true,
    },
    lastHeartbeat: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: true }
);

export const EditorLock =
  mongoose.models.EditorLock || mongoose.model('EditorLock', editorLockSchema);

