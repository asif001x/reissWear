import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Media } from '../../media/media.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { testImage } from '../../../../tests/helpers/catalogue.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { ORIGIN, createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

// Home page promo banner (`home_promo`, API `homePromo`) and newsletter sign-up
// (`home_newsletter`, API `homeNewsletter`), edited in /admin/settings.

useTestDatabase();
const app = createTestApp();

const SETTINGS = '/api/v1/admin/settings';
const PUBLIC = '/api/v1/settings/public';
let admin;

beforeEach(async () => {
  await seedSystemRoles();
  admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
});

const publicSettings = async () => (await request(app).get(PUBLIC)).body.data;

describe('home promo banner', () => {
  it('is ON with the built-in text and photo on a fresh installation', async () => {
    expect((await publicSettings()).homePromo).toMatchObject({
      enabled: true,
      title: 'Soft light, warm materials, slower evenings.',
      ctaLink: '/c/home',
      image: null,
    });
  });

  it('saves text, button, photo and OFF; public and audited', async () => {
    const media = (await admin.upload('/api/v1/admin/media', await testImage())).body.data.media;
    const res = await admin.patch(SETTINGS, {
      homePromo: {
        enabled: false,
        eyebrow: 'Eid',
        title: 'Eid collection',
        body: 'New panjabi',
        ctaLabel: 'Shop now',
        ctaLink: '/c/clothing',
        imageId: media.id,
        imageAlt: 'Panjabi',
      },
    });
    expect(res.status).toBe(200);
    expect((await publicSettings()).homePromo).toMatchObject({
      enabled: false,
      title: 'Eid collection',
      ctaLink: '/c/clothing',
      image: expect.objectContaining({ mediaId: media.id, url: media.url }),
    });
    const entries = await AuditLog.find({ action: 'settings.updated' }).lean();
    expect(entries.map((e) => e.metadata.setting).sort()).toEqual(
      ['body', 'ctaLabel', 'ctaLink', 'enabled', 'eyebrow', 'image', 'imageAlt', 'title'].sort(),
    );
    expect(entries.find((e) => e.metadata.setting === 'image').metadata.after).toBe(media.id);

    // Back to the built-in photo: the uploaded one is released (deleted).
    expect((await admin.patch(SETTINGS, { homePromo: { imageId: null } })).status).toBe(200);
    expect((await publicSettings()).homePromo.image).toBeNull();
    expect(await Media.findById(media.id)).toBeNull();
  });

  it('refuses a button without a link, an outside link and an empty heading', async () => {
    const noLink = await admin.patch(SETTINGS, { homePromo: { ctaLink: '' } });
    expect(noLink.status).toBe(400);
    expect(noLink.body.error.details[0].path).toBe('body.homePromo.ctaLink');
    const outside = await admin.patch(SETTINGS, { homePromo: { ctaLink: 'https://evil.example' } });
    expect(outside.status).toBe(400);
    expect((await admin.patch(SETTINGS, { homePromo: { title: ' ' } })).status).toBe(400);
    // No button at all is fine.
    const noButton = await admin.patch(SETTINGS, { homePromo: { ctaLabel: '', ctaLink: '' } });
    expect(noButton.status).toBe(200);
  });

  it('needs settings:update (403 for other staff, 401 signed out)', async () => {
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await support.patch(SETTINGS, { homePromo: { enabled: false } })).status).toBe(403);
    const signedOut = await request(app)
      .patch(SETTINGS)
      .set('Origin', ORIGIN)
      .send({ homePromo: { enabled: false } });
    expect(signedOut.status).toBe(401);
    expect((await publicSettings()).homePromo.enabled).toBe(true);
  });
});

describe('home newsletter settings', () => {
  it('is ON by default and saves its text and OFF', async () => {
    expect((await publicSettings()).homeNewsletter).toMatchObject({
      enabled: true,
      buttonLabel: 'Subscribe',
    });
    const res = await admin.patch(SETTINGS, {
      homeNewsletter: { enabled: false, title: 'Join us', body: '', buttonLabel: 'Join' },
    });
    expect(res.status).toBe(200);
    expect((await publicSettings()).homeNewsletter).toEqual({
      enabled: false,
      title: 'Join us',
      body: '',
      buttonLabel: 'Join',
    });
    const noLabel = await admin.patch(SETTINGS, { homeNewsletter: { buttonLabel: '' } });
    expect(noLabel.status).toBe(400);
    expect((await admin.patch(SETTINGS, { homeNewsletter: { extra: 1 } })).status).toBe(400);
  });
});

describe('home "why shop with us" strip', () => {
  const item = (extra = {}) => ({ icon: 'truck', title: 'Fast delivery', body: '', ...extra });

  it('shows the previous four items by default, publicly', async () => {
    const strip = (await publicSettings()).homeValueProps;
    expect(strip.enabled).toBe(true);
    expect(strip.items.map((i) => i.title)).toEqual([
      'Clear delivery costs',
      '30-day returns',
      'Better materials',
      'Built to last',
    ]);
  });

  it('replaces the items in order, turns the strip off and audits it', async () => {
    const items = [item({ icon: 'card', title: 'Cash on delivery' }), item({ body: 'Dhaka' })];
    const res = await admin.patch(SETTINGS, { homeValueProps: { enabled: false, items } });
    expect(res.status).toBe(200);
    expect((await publicSettings()).homeValueProps).toEqual({ enabled: false, items });
    const entries = await AuditLog.find({ action: 'settings.updated' }).lean();
    expect(entries.map((e) => e.metadata.setting).sort()).toEqual(['enabled', 'items']);
    expect(entries.find((e) => e.metadata.setting === 'items').metadata.after).toEqual(items);
    // No items at all is allowed (the strip is hidden).
    expect((await admin.patch(SETTINGS, { homeValueProps: { items: [] } })).status).toBe(200);
  });

  it('refuses more than 4 items, unknown icons, empty titles and extra fields', async () => {
    const tooMany = Array.from({ length: 5 }, () => item());
    for (const homeValueProps of [
      { items: tooMany },
      { items: [item({ icon: 'skull' })] },
      { items: [item({ title: ' ' })] },
      { items: [{ ...item(), link: '/x' }] },
      { items: [item({ title: 'x'.repeat(61) })] },
    ]) {
      expect((await admin.patch(SETTINGS, { homeValueProps })).status).toBe(400);
    }
    expect((await publicSettings()).homeValueProps.items).toHaveLength(4);
  });

  it('needs settings:update', async () => {
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    const res = await support.patch(SETTINGS, { homeValueProps: { enabled: false } });
    expect(res.status).toBe(403);
  });
});
