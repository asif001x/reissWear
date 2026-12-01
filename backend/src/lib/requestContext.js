/**
 * Who sent a request, for sessions and audit entries: client IP (honours `trust proxy`),
 * User-Agent and request id. Controllers build it; services receive it as plain data.
 * @param {import('express').Request} req
 * @returns {{ ip: string | undefined, userAgent: string | undefined, requestId: string | undefined }}
 */
export const requestContext = (req) => ({
  ip: req.ip,
  userAgent: req.get?.('user-agent'),
  requestId: req.id,
});
