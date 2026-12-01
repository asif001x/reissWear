/**
 * CORS options for an explicit origin allowlist. Credentials are allowed, so a
 * wildcard origin is never used (env validation also rejects "*").
 * @param {string[]} allowedOrigins
 * @returns {import('cors').CorsOptions}
 */
export function buildCorsOptions(allowedOrigins) {
  const allowed = new Set(allowedOrigins);
  return {
    // Requests without an Origin header (curl, server-to-server, same-origin) are not CORS requests.
    origin: (origin, callback) => callback(null, !origin || allowed.has(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-Order-Key',
      'X-Request-Id',
    ],
    exposedHeaders: [
      'X-Request-Id',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
    ],
    maxAge: 600,
  };
}
