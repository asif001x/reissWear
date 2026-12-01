import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Media } from '../../media/media.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Setting } from '../setting.model.js';
import { testImage } from '../../../../tests/helpers/catalogue.js';
import { signedInCustomer } from '../../../../tests/helpers/commerce.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

// Home page banner (settings group `home_hero`, API name `homeHero`): the built-in design or
// an image slider of up to 5 uploaded images, edited in /admin/settings.

useTestDatabase();
const app = createTestApp();

const SETTINGS = '/api/v1/admin/settings';
const PUBLIC = '/api/v1/settings/public';
let admin;

beforeEach(async () => {
  await seedSystemRoles();
  admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
});

const save = (as, homeHero) => as.patch(SETTINGS, { homeHero });
const publicHero = async () => (await request(app).get(PUBLIC)).body.data.homeHero;
const upload = async () =>
  (await admin.upload('/api/v1/admin/media', await testImage())).body.data.media;
const slide = (media, extra = {}) => ({ imageId: media.id, alt: 'Banner', link: '', ...extra });

describe('home page banner', () => {
  it('a fresh installation shows the built-in banner (no slides), publicly', async () => {
    const res = await request(app).get(PUBLIC);
    expect(res.status).toBe(200);
    expect(res.body.data.homeHero).toMatchObject({
      mode: 'classic',
      intervalSeconds: 5,
      slides: [],
    });
    expect(res.body.data.store).toBeDefined();
  });

  it('switches to the slider with ordered slides, links and alt text', async () => {
    const [a, b] = [await upload(), await upload()];
    const res = await save(admin, {
      mode: 'slider',
      intervalSeconds: 7,
      slides: [
        slide(a, { alt: 'Explore the collection', link: '/products?sort=newest' }),
        slide(b, { alt: 'Panjabi', link: '/c/clothing' }),
      ],
    });
    expect(res.status).toBe(200);
    const expected = {
      mode: 'slider',
      intervalSeconds: 7,
      slides: [
        {
          image: expect.objectContaining({ mediaId: a.id, url: a.url }),
          alt: 'Explore the collection',
          link: '/products?sort=newest',
        },
        {
          image: expect.objectContaining({ mediaId: b.id, url: b.url }),
          alt: 'Panjabi',
          link: '/c/clothing',
        },
      ],
    };
    expect(res.body.data.settings.homeHero).toMatchObject(expected);
    expect(await publicHero()).toMatchObject(expected);
    const doc = await Setting.findOne({ key: 'home_hero' }).lean();
    for (const m of [a, b]) {
      expect((await Media.findById(m.id).lean()).usage).toEqual([
        { entityType: 'setting', entityId: doc._id },
      ]);
    }
  });

  it('reorders, replaces and removes slides; images no longer used are deleted', async () => {
    const [a, b, c] = [await upload(), await upload(), await upload()];
    await save(admin, { mode: 'slider', slides: [slide(a), slide(b)] });

    let res = await save(admin, { slides: [slide(b), slide(c)] });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.homeHero.slides.map((s) => s.image.mediaId)).toEqual([
      b.id,
      c.id,
    ]);
    expect(await Media.exists({ _id: a.id })).toBeNull();
    expect(await Media.exists({ _id: b.id })).not.toBeNull();

    // Back to the built-in banner with no slides: everything is released.
    res = await save(admin, { mode: 'classic', slides: [] });
    expect(res.status).toBe(200);
    expect(await publicHero()).toMatchObject({ mode: 'classic', intervalSeconds: 5, slides: [] });
    expect(await Media.exists({ _id: b.id })).toBeNull();
    expect(await Media.exists({ _id: c.id })).toBeNull();
  });

  it('keeps the slides when switching back to the built-in banner', async () => {
    const a = await upload();
    await save(admin, { mode: 'slider', slides: [slide(a)] });
    await save(admin, { mode: 'classic' });
    const hero = await publicHero();
    expect(hero.mode).toBe('classic');
    expect(hero.slides).toHaveLength(1);
    expect(await Media.exists({ _id: a.id })).not.toBeNull();
  });

  it('allows at most 5 images and needs at least one for the slider', async () => {
    const images = [];
    for (let i = 0; i < 6; i += 1) images.push(await upload());
    let res = await save(admin, { mode: 'slider', slides: images.map((m) => slide(m)) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');

    res = await save(admin, { mode: 'slider', slides: images.slice(0, 5).map((m) => slide(m)) });
    expect(res.status).toBe(200);

    // Removing every slide while the slider is on is refused; nothing changes.
    res = await save(admin, { slides: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      expect.objectContaining({ path: 'body.homeHero.slides' }),
    ]);
    expect((await publicHero()).slides).toHaveLength(5);

    // The slider without images from the start is refused too.
    await save(admin, { mode: 'classic', slides: [] });
    res = await save(admin, { mode: 'slider' });
    expect(res.status).toBe(400);
    expect((await publicHero()).mode).toBe('classic');
  });

  it('refuses an image id that is not an uploaded image, and rolls back', async () => {
    const a = await upload();
    const res = await save(admin, {
      mode: 'slider',
      slides: [slide(a), { imageId: 'a'.repeat(24), alt: '', link: '' }],
    });
    expect(res.status).toBe(404);
    expect(res.body.error.details[0].path).toBe('body.homeHero.slides.1.imageId');
    expect(await publicHero()).toMatchObject({ mode: 'classic', slides: [] });
    expect((await Media.findById(a.id).lean()).usage).toEqual([]);
  });

  it('validates every field (links stay inside the shop)', async () => {
    const a = await upload();
    for (const homeHero of [
      { mode: 'carousel' },
      { intervalSeconds: 2 },
      { intervalSeconds: 16 },
      { intervalSeconds: 4.5 },
      { slides: [slide(a, { link: 'https://evil.example' })] },
      { slides: [slide(a, { link: '//evil.example' })] },
      { slides: [slide(a, { link: 'javascript:alert(1)' })] },
      { slides: [slide(a, { alt: 'x'.repeat(121) })] },
      { slides: [slide(a, { image: { url: 'https://evil.example/x.png' } })] },
      { slides: [{ imageId: a.id }] },
      { slides: 'all' },
      { theme: 'dark' },
      {},
    ]) {
      const res = await save(admin, homeHero);
      expect(res.status, JSON.stringify(homeHero)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await publicHero()).toMatchObject({ mode: 'classic', intervalSeconds: 5, slides: [] });
  });

  it('only staff with settings:update may edit', async () => {
    for (const slug of [SYSTEM_ROLES.ORDER_MANAGER, SYSTEM_ROLES.SUPPORT]) {
      const staff = await signedInAccount(app, { roleSlug: slug });
      expect((await save(staff, { intervalSeconds: 9 })).status).toBe(403);
    }
    const customer = await signedInCustomer(app);
    expect((await save(customer, { intervalSeconds: 9 })).status).toBe(403);
    expect(
      (
        await request(app)
          .patch(SETTINGS)
          .send({ homeHero: { intervalSeconds: 9 } })
      ).status,
    ).toBe(401);
    expect((await publicHero()).intervalSeconds).toBe(5);
  });

  it('audits each changed field; slides are recorded by image id', async () => {
    const a = await upload();
    await save(admin, {
      mode: 'slider',
      slides: [slide(a, { alt: 'Sale', link: '/products' })],
    });
    const entries = await AuditLog.find({ action: 'settings.updated' }).sort({ _id: 1 }).lean();
    expect(entries.map((e) => [e.metadata.key, e.metadata.setting])).toEqual([
      ['home_hero', 'mode'],
      ['home_hero', 'slides'],
    ]);
    expect(entries[1].metadata).toMatchObject({
      before: [],
      after: [{ mediaId: a.id, alt: 'Sale', link: '/products' }],
    });
  });
});

describe('built-in banner (heading, text, photo and buttons)', () => {
  it('starts with the built-in text and photo', async () => {
    expect(await publicHero()).toMatchObject({
      eyebrow: 'The Autumn Edit',
      title: 'Considered essentials, made to last.',
      image: null,
      primaryCtaLabel: 'Shop new arrivals',
      primaryCtaLink: '/products?sort=newest',
      secondaryCtaLabel: 'Explore clothing',
      secondaryCtaLink: '/c/clothing',
    });
  });

  it('saves the text, buttons and photo; a replaced photo is deleted', async () => {
    const photo = await upload();
    const changes = {
      eyebrow: 'Eid Collection',
      title: 'Panjabi for every occasion',
      body: 'Cotton and silk.\nMade in Bangladesh.',
      imageId: photo.id,
      imageAlt: 'A green panjabi',
      primaryCtaLabel: 'Shop panjabi',
      primaryCtaLink: '/c/panjabi',
      secondaryCtaLabel: '',
      secondaryCtaLink: '',
    };
    let res = await save(admin, changes);
    expect(res.status).toBe(200);
    const { imageId, ...text } = changes;
    expect(await publicHero()).toMatchObject({
      ...text,
      image: expect.objectContaining({ mediaId: imageId, url: photo.url }),
    });

    const next = await upload();
    res = await save(admin, { imageId: next.id });
    expect(res.body.data.settings.homeHero.image.mediaId).toBe(next.id);
    expect(await Media.exists({ _id: photo.id })).toBeNull();

    // Back to the built-in photo.
    res = await save(admin, { imageId: null });
    expect(res.body.data.settings.homeHero.image).toBeNull();
    expect(await Media.exists({ _id: next.id })).toBeNull();
  });

  it('an image used as the photo and as a slide is kept while either uses it', async () => {
    const shared = await upload();
    await save(admin, { imageId: shared.id, slides: [slide(shared)] });
    await save(admin, { slides: [] });
    expect(await Media.exists({ _id: shared.id })).not.toBeNull();
    const doc = await Setting.findOne({ key: 'home_hero' }).lean();
    expect((await Media.findById(shared.id).lean()).usage).toEqual([
      { entityType: 'setting', entityId: doc._id },
    ]);
    await save(admin, { imageId: null });
    expect(await Media.exists({ _id: shared.id })).toBeNull();
  });

  it('validates the heading, buttons and links', async () => {
    for (const homeHero of [
      { title: '' },
      { title: '   ' },
      { title: 'x'.repeat(91) },
      { eyebrow: 'x'.repeat(41) },
      { body: 'x'.repeat(241) },
      { primaryCtaLabel: 'x'.repeat(31) },
      { primaryCtaLink: 'https://evil.example' },
      { secondaryCtaLink: '//evil.example' },
      { primaryCtaLink: '' }, // the button still has a label
      { secondaryCtaLabel: 'Go', secondaryCtaLink: '' },
      { image: { url: 'https://evil.example/x.png' } },
    ]) {
      const res = await save(admin, homeHero);
      expect(res.status, JSON.stringify(homeHero)).toBe(400);
    }
    const res = await save(admin, { primaryCtaLink: '' });
    expect(res.body.error.details).toEqual([
      expect.objectContaining({ path: 'body.homeHero.primaryCtaLink' }),
    ]);
    // A button without a label is hidden, so it needs no link.
    expect((await save(admin, { primaryCtaLabel: '', primaryCtaLink: '' })).status).toBe(200);
  });

  it('refuses a photo that is not an uploaded image', async () => {
    const res = await save(admin, { imageId: 'a'.repeat(24) });
    expect(res.status).toBe(404);
    expect(res.body.error.details[0].path).toBe('body.homeHero.imageId');
  });
});
