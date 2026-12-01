import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { readCookie } from '../lib/cookies.js';

/**
 * Device cookie of the order limit: a random id per browser (not linked to an account, no
 * personal data). httpOnly (scripts cannot read or copy it), SameSite=Strict, Secure in
 * production, and only sent to the order routes. Clearing cookies gives a new id: that is why
 * the limit can also count by IP address (`order_limits.mode`).
 */
export const DEVICE_COOKIE_NAME = 'shop_device';
export const DEVICE_COOKIE_PATH = '/api/v1/orders';
const DEVICE_ID = /^[A-Za-z0-9_-]{32}$/;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

const newDeviceId = () => randomBytes(24).toString('base64url'); // 32 characters

/**
 * Who is placing an order, for the order limit: `req.orderClient = { deviceId, ip }`. A
 * browser without a valid device cookie gets a new id, set on the response and used for this
 * order. The IP address is `req.ip` (honours `trust proxy`). `enabled: false` (test apps)
 * leaves `req.orderClient` null, so no order is limited.
 * @param {{ enabled?: boolean }} [options]
 */
export function orderClient({ enabled = true } = {}) {
  return (req, res, next) => {
    if (!enabled) {
      req.orderClient = null;
      return next();
    }
    let deviceId = readCookie(req, DEVICE_COOKIE_NAME);
    if (!deviceId || !DEVICE_ID.test(deviceId)) {
      deviceId = newDeviceId();
      res.cookie(DEVICE_COOKIE_NAME, deviceId, {
        httpOnly: true,
        secure: env.COOKIE_SECURE,
        sameSite: 'strict',
        path: DEVICE_COOKIE_PATH,
        maxAge: YEAR_MS,
      });
    }
    req.orderClient = { deviceId, ip: req.ip };
    return next();
  };
}
