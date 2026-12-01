import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ALL_AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { apiResponse, mockApi, renderRoute } from '../../../test/renderRoute.jsx';
import { AUDIT_TARGET_LABELS, auditActionLabel } from '../labels.js';
import {
  apiPage,
  auditEntry,
  pageMeta,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from '../test/fixtures.js';

describe('catalogue on the dashboard', () => {
  it('shows real counts from the product and inventory lists', async () => {
    const user = staffWith([P.PRODUCT_READ, P.INVENTORY_READ]);
    mockApi({
      ...sessionAs(user),
      'GET /admin/products': (config) =>
        apiPage([], pageMeta({ active: 12, draft: 3 }[config.params.status])),
      'GET /admin/inventory': (config) =>
        apiPage([], pageMeta({ low: 4, out: 1 }[config.params.stock])),
    });
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    const card = (await screen.findByRole('heading', { name: 'Catalogue' })).closest('section');
    expect(await within(card).findByText('12')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /Drafts\s*3/ })).toHaveAttribute(
      'href',
      '/admin/products?status=draft',
    );
    expect(within(card).getByRole('link', { name: /Low-stock variants\s*4/ })).toHaveAttribute(
      'href',
      '/admin/inventory?stock=low',
    );
    expect(within(card).getByText('1')).toBeInTheDocument();
  });

  it('is hidden from staff without product or inventory access', async () => {
    const user = staffWith([P.CATEGORY_READ]);
    mockApi(sessionAs(user));
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    await screen.findByRole('heading', { name: 'Dashboard' });
    expect(screen.queryByRole('heading', { name: 'Catalogue' })).not.toBeInTheDocument();
  });
});

describe('catalogue events in the audit log', () => {
  it('every audit action and target type has a readable label', () => {
    for (const action of ALL_AUDIT_ACTIONS) {
      // The fallback label is "<entity>: <verb>"; a real label never contains ": ".
      expect(auditActionLabel(action), action).not.toContain(':');
    }
    for (const type of Object.values(AUDIT_TARGET_TYPES)) {
      expect(AUDIT_TARGET_LABELS[type], type).toBeTruthy();
    }
  });

  it('links catalogue targets to their admin page', async () => {
    const entry = auditEntry({
      action: 'inventory.adjusted',
      target: { type: 'product', id: 'f00000000000000000000001' },
      metadata: { sku: 'TEE', delta: -2, stockBefore: 5, stockAfter: 3, reason: 'damaged' },
    });
    const user = staffUser();
    mockApi({
      ...sessionAs(user),
      [`GET /admin/audit-logs/${entry.id}`]: () => apiResponse({ auditLog: entry }),
    });
    renderRoute(`/admin/audit-logs/${entry.id}`, { preloadedState: signedInStaff(user) });
    expect(await screen.findByRole('heading', { name: 'Stock adjusted' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'f00000000000000000000001' })).toHaveAttribute(
      'href',
      '/admin/products/f00000000000000000000001',
    );
    expect(screen.getByText('Stock Before')).toBeInTheDocument();
  });
});
