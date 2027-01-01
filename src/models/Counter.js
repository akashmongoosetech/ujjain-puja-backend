import mongoose from 'mongoose';

// Atomic counters for race-free sequential numbers (receipt numbers etc.).
const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

export const Counter = mongoose.model('Counter', counterSchema);

/** Atomically increment and return the next sequence value for a named counter. */
export async function nextSequence(name) {
  const doc = await Counter.findOneAndUpdate(
    { _id: String(name) },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return doc.seq;
}
