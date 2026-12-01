import mongoose from 'mongoose';

/** Runs `fn(session)` in a MongoDB transaction (replica set required, ADR-006). */
export async function inTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => fn(session));
  } finally {
    await session.endSession();
  }
}
