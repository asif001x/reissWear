import { randomInt } from 'node:crypto';

/**
 * Human-readable order numbers: `ORD-YYMMDD-XXXXXX` (UTC date + 6 random characters).
 *
 * - Not sequential: the number does not reveal how many orders the shop takes, and no counter
 *   document becomes a write hotspot that every order transaction would conflict on.
 * - Collision-resistant: 31^6 ≈ 887 million values per day from a CSPRNG. Uniqueness is still
 *   guaranteed by the unique index; on the (very unlikely) duplicate, placement retries with a
 *   new number (orders.service `placeOrder`).
 * - Easy to read aloud: no 0/O, 1/I/L.
 */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generateOrderNumber(now = new Date()) {
  const date = now.toISOString().slice(2, 10).replaceAll('-', '');
  let suffix = '';
  for (let i = 0; i < 6; i += 1) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `ORD-${date}-${suffix}`;
}
