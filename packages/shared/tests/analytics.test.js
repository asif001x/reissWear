import { describe, expect, it } from 'vitest';
import { ANALYTICS_BUCKETS, ANALYTICS_PERIODS } from '../src/constants/analytics.js';
import { PERMISSIONS as P } from '../src/constants/permissions.js';
import { SYSTEM_ROLES, SYSTEM_ROLE_PERMISSIONS, hasPermission } from '../src/constants/roles.js';
import { salesAnalyticsQuery, topProductsQuery } from '../src/schemas/analytics.js';

describe('analytics schemas', () => {
  it('period defaults to daily and only known periods pass', () => {
    expect(salesAnalyticsQuery.parse({})).toEqual({ period: 'daily' });
    for (const period of Object.values(ANALYTICS_PERIODS)) {
      expect(salesAnalyticsQuery.parse({ period }).period).toBe(period);
      expect(ANALYTICS_BUCKETS[period]).toBeGreaterThan(0);
    }
    expect(salesAnalyticsQuery.safeParse({ period: 'hourly' }).success).toBe(false);
    // Strict: unknown filters are refused, not ignored.
    expect(salesAnalyticsQuery.safeParse({ from: '2026-01-01' }).success).toBe(false);
  });

  it('top products: limit 1–10, default 5', () => {
    expect(topProductsQuery.parse({})).toEqual({ period: 'daily', limit: 5 });
    expect(topProductsQuery.parse({ limit: '10' }).limit).toBe(10);
    expect(topProductsQuery.safeParse({ limit: '0' }).success).toBe(false);
    expect(topProductsQuery.safeParse({ limit: '11' }).success).toBe(false);
  });

  it('only Admin and Super Admin hold analytics:read among the system roles', () => {
    const holders = Object.entries(SYSTEM_ROLE_PERMISSIONS)
      .filter(([, permissions]) => permissions.includes(P.ANALYTICS_READ))
      .map(([slug]) => slug);
    expect(holders.sort()).toEqual([SYSTEM_ROLES.ADMIN, SYSTEM_ROLES.SUPER_ADMIN].sort());
    expect(
      hasPermission({ role: 'custom', permissions: [P.ANALYTICS_READ] }, P.ANALYTICS_READ),
    ).toBe(true);
  });
});
