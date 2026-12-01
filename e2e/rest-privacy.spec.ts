/**
 * What an anonymous visitor may learn about a PRIVATE event, and the read-side
 * bounds of the public REST routes.
 *   P1  masked rows carry no slug, guid, notes, excerpt, image or author
 *   P2  core /wp/v2/soli_event/{id} follows the single page: no PUBLIC date, no read
 *   P3  GET /events/{id} requires a published event or edit rights
 *   P4  /events/future clamps page and page size; /events caps the date range
 *   P5  next-concert does not link a masked event (concert-hero: concert_hero.spec.ts)
 */
import { test, expect } from '@wordpress/e2e-test-utils-playwright';
import { apiFor, pageFor } from './fixtures/roles';
import { SEED_PREFIX, title, type CatalogueKey } from './fixtures/catalogue';

const SECRET_SLUG = `viz-secret-${Math.random().toString(36).slice(2, 8)}`;
const SECRET_EXCERPT = 'secret-excerpt-text';
const SECRET_NOTE = 'secret-note-text';
const DAY = '2031-03-03';

let secretId = 0;
const idByKey: Partial<Record<CatalogueKey, number>> = {};

const MASKED_FIELDS = ['post_name', 'guid', 'notes', 'post_excerpt', 'featured_image', 'featured_image_id', 'post_author'];

test.beforeAll(async () => {
    const admin = await apiFor('admin');
    const created = await admin.post('/wp-json/wp/v2/soli_event', {
        data: { title: 'VIZ-secret-private', slug: SECRET_SLUG, excerpt: SECRET_EXCERPT, status: 'publish' },
    });
    expect(created.ok()).toBeTruthy();
    secretId = (await created.json()).id;
    const dates = await admin.post(`/wp-json/soli_event/v1/events/${secretId}`, {
        data: [
            {
                start_date: `${DAY} 20:00:00`,
                end_date: `${DAY} 22:00:00`,
                status: 'PRIVATE',
                is_concert: false,
                notes: SECRET_NOTE,
            },
        ],
    });
    expect(dates.ok()).toBeTruthy();

    const posts = (await (
        await admin.get(`/wp-json/wp/v2/soli_event?search=${encodeURIComponent(SEED_PREFIX)}&status=any&per_page=100`)
    ).json()) as Array<{ id: number; title: { rendered: string } }>;
    for (const key of ['private-only', 'date-public', 'post-draft', 'post-private', 'post-pending'] as CatalogueKey[]) {
        idByKey[key] = posts.find((p) => p.title.rendered === title(key))?.id;
        expect(idByKey[key], `seed id for ${key}`).toBeTruthy();
    }
    await admin.dispose();
});

function expectMasked(row: Record<string, unknown>) {
    expect(row.post_title).toBe('private');
    for (const field of MASKED_FIELDS) {
        if (field in row) expect(row[field], field).toBeFalsy();
    }
}

test.describe('P1 masked PRIVATE rows', () => {
    test('GET /events?start_date&end_date blanks the identifying fields', async () => {
        const api = await apiFor('anonymous');
        const res = await api.get(`/wp-json/soli_event/v1/events?start_date=${DAY}&end_date=2031-03-04`);
        const text = await res.text();
        const rows = JSON.parse(text) as Array<Record<string, unknown>>;
        const row = rows.find((r) => Number(r.ID) === secretId)!;
        expect(row).toBeTruthy();
        expectMasked(row);
        expect(text).not.toContain(SECRET_SLUG);
        expect(text).not.toContain(SECRET_NOTE);
        await api.dispose();
    });

    test('logged-in users still get the full row', async () => {
        const api = await apiFor('subscriber');
        const rows = (await (
            await api.get(`/wp-json/soli_event/v1/events?start_date=${DAY}&end_date=2031-03-04`)
        ).json()) as Array<Record<string, unknown>>;
        const row = rows.find((r) => Number(r.ID) === secretId)!;
        expect(row.post_name).toBe(SECRET_SLUG);
        expect(row.notes).toBe(SECRET_NOTE);
        await api.dispose();
    });

    test('GET /events/future blanks the identifying fields, excerpt included', async () => {
        const api = await apiFor('anonymous');
        const res = await api.get('/wp-json/soli_event/v1/events/future/1/100');
        const text = await res.text();
        const masked = (JSON.parse(text).events as Array<Record<string, unknown>>).filter(
            (e) => e.status === 'PRIVATE'
        );
        expect(masked.length).toBeGreaterThan(0);
        masked.forEach(expectMasked);
        // The seeded private events have content, so get_the_excerpt() would derive one.
        expect(text).not.toContain('Seeded visibility fixture: private-only');
        expect(text).not.toContain('viz-private-only');
        await api.dispose();
    });
});

test.describe('P2 core REST follows the single-page rule', () => {
    test('anonymous cannot read an event without a PUBLIC date', async () => {
        const api = await apiFor('anonymous');
        for (const id of [idByKey['private-only'], secretId]) {
            const res = await api.get(`/wp-json/wp/v2/soli_event/${id}`);
            expect([401, 403]).toContain(res.status());
            expect(await res.text()).not.toContain('VIZ');
        }
        expect((await api.get(`/wp-json/wp/v2/soli_event/${idByKey['date-public']}`)).ok()).toBeTruthy();
        await api.dispose();
    });

    test('anonymous collection and slug lookups do not list it', async () => {
        const api = await apiFor('anonymous');
        const res = await api.get(`/wp-json/wp/v2/soli_event?slug=${SECRET_SLUG}`);
        expect(await res.text()).not.toContain('VIZ-secret-private');
        await api.dispose();
    });

    test('a logged-in user may read it, as on the single page', async () => {
        const api = await apiFor('subscriber');
        expect((await api.get(`/wp-json/wp/v2/soli_event/${secretId}`)).ok()).toBeTruthy();
        await api.dispose();
    });
});

test.describe('P3 GET /events/{id} respects post status', () => {
    for (const key of ['post-draft', 'post-pending', 'post-private'] as CatalogueKey[]) {
        test(`anonymous and subscriber get nothing for ${key}`, async () => {
            for (const role of ['anonymous', 'subscriber'] as const) {
                const api = await apiFor(role);
                const res = await api.get(`/wp-json/soli_event/v1/events/${idByKey[key]}`);
                expect([401, 403], `${role} on ${key}`).toContain(res.status());
                await api.dispose();
            }
        });
    }

    test('editors still read unpublished events; unknown ids are 404', async () => {
        const api = await apiFor('editor');
        const res = await api.get(`/wp-json/soli_event/v1/events/${idByKey['post-draft']}`);
        expect(res.status()).toBe(200);
        expect((await api.get('/wp-json/soli_event/v1/events/99999999')).status()).toBe(404);
        await api.dispose();
    });

    test('anonymous reads of a published event mask PRIVATE notes', async () => {
        const api = await apiFor('anonymous');
        const res = await api.get(`/wp-json/soli_event/v1/events/${secretId}`);
        expect(res.ok()).toBeTruthy();
        expect(await res.text()).not.toContain(SECRET_NOTE);
        await api.dispose();
    });
});

test.describe('P4 public read bounds', () => {
    test('/events/future never errors on page or size 0 and caps the page size', async () => {
        const api = await apiFor('anonymous');
        for (const path of ['1/0', '0/10', '0/0']) {
            const res = await api.get(`/wp-json/soli_event/v1/events/future/${path}`);
            expect(res.status(), path).toBeLessThan(300);
            // With WP_DEBUG_DISPLAY a fatal still answers 200, so check the body too.
            const text = await res.text();
            expect(text, path).not.toMatch(/Fatal error|database error|Warning:/);
            if (res.status() === 200) expect(() => JSON.parse(text), path).not.toThrow();
        }
        const big = await (await api.get('/wp-json/soli_event/v1/events/future/1/100000')).json();
        expect(big.events.length).toBeLessThanOrEqual(100);
        await api.dispose();
    });

    test('/events refuses a range over a year or a reversed range', async () => {
        const api = await apiFor('anonymous');
        expect((await api.get('/wp-json/soli_event/v1/events?start_date=2000-01-01&end_date=2040-01-01')).status()).toBe(400);
        expect((await api.get('/wp-json/soli_event/v1/events?start_date=2031-03-04&end_date=2031-03-03')).status()).toBe(400);
        expect((await api.get('/wp-json/soli_event/v1/events?start_date=2031-01-01&end_date=2031-12-31')).status()).toBeLessThan(300);
        await api.dispose();
    });
});

test.describe('P5 blocks do not reveal a masked event', () => {
    test('next-concert shows the masked title without a link', async ({ admin, editor, page, browser }) => {
        const anon = await apiFor('anonymous');
        const catPriv = (await (await anon.get('/wp-json/wp/v2/categories?slug=viz-nc-priv')).json())[0]?.id;
        await anon.dispose();

        await admin.createNewPost({ postType: 'page', title: `NC link ${Math.random().toString(36).slice(2, 8)}` });
        await editor.insertBlock({ name: 'soli/next-concert', attributes: { onlyConcerts: true, categoryId: catPriv } });
        await editor.publishPost();
        const url = await page.evaluate(() => (window as any).wp.data.select('core/editor').getPermalink());

        const { context, page: view } = await pageFor(browser, 'anonymous');
        await view.goto(url);
        await expect(view.locator('.soli-next-concert__title')).toContainText('private');
        await expect(view.locator('a.soli-next-concert__title')).toHaveCount(0);
        expect(await view.content()).not.toContain('viz-nc-private');
        await context.close();
    });
});
