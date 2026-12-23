import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Phase PERF: records which steps and pieces a write request changes (see workEvents.js).
 * No app imports here, so the models can load it without an import cycle.
 */

export const workChangeStore = new AsyncLocalStorage();
export const idText = (v) => (v == null ? null : String(v?._id || v));

const record = (key, ...ids) => {
  const changes = workChangeStore.getStore();
  if (!changes) return;
  for (const id of ids) if (id) changes[key].add(idText(id));
};

/** Ids (and pieces) of the documents a query will touch: read before the write, in write requests only. */
async function recordQueryTargets(query, stepModel) {
  if (!workChangeStore.getStore()) return;
  const docs = await query.model
    .find(query.getFilter())
    .select(stepModel ? '_id contentPieceId' : '_id')
    .session(query.getOptions().session || null)
    .lean();
  for (const d of docs) {
    if (stepModel) {
      record('workItemIds', d._id);
      record('pieceIds', d.contentPieceId);
    } else {
      record('pieceIds', d._id);
    }
  }
}

/** Schema hooks that record changes (call before the model is compiled). */
export function trackChanges(schema, { stepModel }) {
  const fromDoc = (doc) => {
    if (!doc) return;
    if (stepModel) {
      record('workItemIds', doc._id);
      record('pieceIds', doc.contentPieceId);
    } else {
      record('pieceIds', doc._id);
    }
  };
  schema.post('save', (doc) => fromDoc(doc));
  schema.post('insertMany', (docs) => (docs || []).forEach(fromDoc));
  schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete'], { document: false, query: true }, async function () {
    await recordQueryTargets(this, stepModel);
  });
  schema.pre('deleteOne', { document: true, query: false }, function () {
    fromDoc(this);
  });
}
