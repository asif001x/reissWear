import argon2 from 'argon2';
import { randomToken } from './tokens.js';

// OWASP Password Storage Cheat Sheet minimum for argon2id: m=19 MiB, t=2, p=1.
export const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
});

export const hashPassword = (plain) => argon2.hash(plain, ARGON2_OPTIONS);

/** Constant-time comparison inside argon2. Returns false (never throws) for malformed hashes. */
export async function verifyPassword(hash, plain) {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

let dummyHashPromise;
/**
 * Spends the same work as a real check when the account does not exist, so response time
 * does not reveal whether an email is registered.
 */
export async function verifyAgainstDummy(plain) {
  dummyHashPromise ??= hashPassword(randomToken());
  await verifyPassword(await dummyHashPromise, plain);
  return false;
}
