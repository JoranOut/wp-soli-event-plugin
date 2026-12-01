/**
 * REST write paths + admin_notes gating.
 *   R4  POST /events/{id}     — requires edit_post on that soli_event, statuses validated
 *   R5  date ids are scoped to the event being saved (legacy route and transport meta)
 *   R6  POST /location        — requires edit_posts (updating an existing one
 *       needs edit_others_posts; see location-admin.spec.ts)
 *   W1  write persists (round-trips through soli_event_apply_dates)
 *   W2  admin_notes read/write gated by cap soli_event_admin_notes (admin only)
 *
 * Uses a dedicated throwaway event (not the shared VIZ catalogue) so parallel
 * read specs are unaffected.
 */
import { test, expect } from '@wordpress/e2e-test-utils-playwright';
import { apiFor } from './fixtures/roles';

const future = { start: '2030-01-01 20:00:00', end: '2030-01-01 22:00:00' };
const datesBody = (adminNotes?: string) => [
    {
        start_date: future.start,
        end_date: future.end,
        status: 'PUBLIC',
        is_concert: false,
        notes: '',
        ...(adminNotes !== undefined ? { admin_notes: adminNotes } : {}),
    },
];

let writeId = 0;

test.beforeAll(async () => {
    const api = await apiFor('admin');
    const res = await api.post('/wp-json/wp/v2/soli_event', {
        data: { title: 'VIZ-write-target', status: 'publish' },
    });
    expect(res.ok()).toBeTruthy();
    writeId = (await res.json()).id;
    await api.dispose();
});

test.describe('POST /events/{id} — capability (R4)', () => {
    test('anonymous is denied', async () => {
        const api = await apiFor('anonymous');
        const res = await api.post(`/wp-json/soli_event/v1/events/${writeId}`, { data: datesBody() });
        expect([401, 403]).toContain(res.status());
        await api.dispose();
    });

    test('subscriber is denied', async () => {
        const api = await apiFor('subscriber');
        const res = await api.post(`/wp-json/soli_event/v1/events/${writeId}`, { data: datesBody() });
        expect([401, 403]).toContain(res.status());
        await api.dispose();
    });

    test('editor may write and the date persists (W1)', async () => {
        const api = await apiFor('editor');
        const res = await api.post(`/wp-json/soli_event/v1/events/${writeId}`, { data: datesBody() });
        expect(res.ok()).toBeTruthy();

        const back = await api.get(`/wp-json/soli_event/v1/events/${writeId}`);
        const rows = (await back.json()) as Array<{ start_date: string; status: string }>;
        expect(rows.some((r) => r.status === 'PUBLIC' && r.start_date.startsWith('2030-01-01'))).toBeTruthy();
        await api.dispose();
    });
});

test.describe('POST /location — capability (R6)', () => {
    const body = { data: { name: 'VIZ Venue', address: 'Teststraat 1' } };
    test('anonymous is denied', async () => {
        const api = await apiFor('anonymous');
        const res = await api.post('/wp-json/soli_event/v1/location', body);
        expect([401, 403]).toContain(res.status());
        await api.dispose();
    });
    test('editor is allowed', async () => {
        const api = await apiFor('editor');
        const res = await api.post('/wp-json/soli_event/v1/location', body);
        expect(res.ok()).toBeTruthy();
        await api.dispose();
    });
});

test.describe('admin_notes gating (W2)', () => {
    test('editor cannot set admin_notes; admin can', async () => {
        // Editor writes a date carrying admin_notes — must NOT be stored.
        const ed = await apiFor('editor');
        await ed.post(`/wp-json/soli_event/v1/events/${writeId}`, { data: datesBody('editor-secret') });
        await ed.dispose();

        const adminApi = await apiFor('admin');
        let rows = (await (await adminApi.get(`/wp-json/soli_event/v1/events/${writeId}`)).json()) as Array<{
            admin_notes?: string;
        }>;
        expect(rows.some((r) => r.admin_notes === 'editor-secret')).toBeFalsy();

        // Admin writes admin_notes — must be stored.
        await adminApi.post(`/wp-json/soli_event/v1/events/${writeId}`, { data: datesBody('admin-secret') });
        rows = (await (await adminApi.get(`/wp-json/soli_event/v1/events/${writeId}`)).json()) as Array<{
            admin_notes?: string;
        }>;
        expect(rows.some((r) => r.admin_notes === 'admin-secret')).toBeTruthy();
        await adminApi.dispose();
    });

    test('admin_notes is stripped from the read response without the cap', async () => {
        // Ensure a value exists (admin set it above / set again to be safe).
        const adminApi = await apiFor('admin');
        await adminApi.post(`/wp-json/soli_event/v1/events/${writeId}`, { data: datesBody('admin-secret') });
        const adminRows = (await (await adminApi.get(`/wp-json/soli_event/v1/events/${writeId}`)).json()) as any[];
        expect(adminRows.every((r) => 'admin_notes' in r)).toBeTruthy();
        await adminApi.dispose();

        // Editor lacks soli_event_admin_notes → field must be absent.
        const ed = await apiFor('editor');
        const edRows = (await (await ed.get(`/wp-json/soli_event/v1/events/${writeId}`)).json()) as any[];
        expect(edRows.every((r) => !('admin_notes' in r))).toBeTruthy();
        await ed.dispose();
    });
});

type DateRow = { id: number; start_date: string; status: string; notes?: string };

async function createEvent(role: 'admin' | 'author' | 'contributor', status: 'publish' | 'draft', label: string) {
    const api = await apiFor(role);
    const res = await api.post('/wp-json/wp/v2/soli_event', {
        data: { title: `VIZ-write-${label}-${Math.random().toString(36).slice(2, 8)}`, status },
    });
    expect(res.ok(), `create ${label} as ${role}`).toBeTruthy();
    const id = (await res.json()).id as number;
    const write = await api.post(`/wp-json/soli_event/v1/events/${id}`, { data: datesBody() });
    expect(write.ok(), `seed date on ${label}`).toBeTruthy();
    await api.dispose();
    return id;
}

async function datesOf(id: number): Promise<DateRow[]> {
    const api = await apiFor('admin');
    const res = await api.get(`/wp-json/soli_event/v1/events/${id}`);
    const rows = res.status() === 204 ? [] : ((await res.json()) as DateRow[]);
    await api.dispose();
    return rows;
}

test.describe('POST /events/{id} — object-level authorisation (R4)', () => {
    let adminEvent = 0;
    let authorEvent = 0;
    let contributorDraft = 0;

    test.beforeAll(async () => {
        adminEvent = await createEvent('admin', 'publish', 'admin');
        authorEvent = await createEvent('author', 'publish', 'author');
        contributorDraft = await createEvent('contributor', 'draft', 'contributor');
    });

    for (const role of ['contributor', 'author'] as const) {
        test(`${role} cannot wipe or rewrite someone else's event`, async () => {
            const before = await datesOf(adminEvent);
            expect(before.length).toBeGreaterThan(0);

            const api = await apiFor(role);
            for (const body of [[], datesBody()]) {
                const res = await api.post(`/wp-json/soli_event/v1/events/${adminEvent}`, { data: body });
                expect([401, 403]).toContain(res.status());
            }
            await api.dispose();
            expect(await datesOf(adminEvent)).toEqual(before);
        });
    }

    test("author cannot touch another author's draft", async () => {
        const before = await datesOf(contributorDraft);
        const api = await apiFor('author');
        const res = await api.post(`/wp-json/soli_event/v1/events/${contributorDraft}`, { data: [] });
        expect([401, 403]).toContain(res.status());
        await api.dispose();
        expect(await datesOf(contributorDraft)).toEqual(before);
    });

    test('author may write their own published event', async () => {
        const api = await apiFor('author');
        const res = await api.post(`/wp-json/soli_event/v1/events/${authorEvent}`, { data: datesBody() });
        expect(res.ok()).toBeTruthy();
        await api.dispose();
    });

    test('contributor may write their own draft', async () => {
        const api = await apiFor('contributor');
        const res = await api.post(`/wp-json/soli_event/v1/events/${contributorDraft}`, { data: datesBody() });
        expect(res.ok()).toBeTruthy();
        await api.dispose();
    });

    test('an id that is not a soli_event is refused', async () => {
        const admin = await apiFor('admin');
        const post = await admin.post('/wp-json/wp/v2/posts', { data: { title: 'VIZ-not-an-event', status: 'draft' } });
        const postId = (await post.json()).id;
        const res = await admin.post(`/wp-json/soli_event/v1/events/${postId}`, { data: datesBody() });
        expect(res.status()).toBe(404);
        await admin.dispose();
    });

    test('an unknown status or a non-array body is refused', async () => {
        const before = await datesOf(adminEvent);
        const ed = await apiFor('editor');
        const bogus = await ed.post(`/wp-json/soli_event/v1/events/${adminEvent}`, {
            data: [{ ...datesBody()[0], status: 'BOGUS' }],
        });
        expect(bogus.status()).toBe(400);
        const notArray = await ed.post(`/wp-json/soli_event/v1/events/${adminEvent}`, {
            headers: { 'Content-Type': 'application/json' },
            data: '',
        });
        expect(notArray.status()).toBe(400);
        await ed.dispose();
        expect(await datesOf(adminEvent)).toEqual(before);
    });
});

test.describe('date ids are scoped to their event (R5)', () => {
    let own = 0;
    let victim = 0;
    let victimDate: DateRow;

    test.beforeAll(async () => {
        own = await createEvent('admin', 'publish', 'own');
        victim = await createEvent('admin', 'publish', 'victim');
        victimDate = (await datesOf(victim))[0];
    });

    const hijack = () => [
        {
            id: victimDate.id,
            start_date: '2035-05-05 10:00:00',
            end_date: '2035-05-05 11:00:00',
            status: 'PUBLIC',
            is_concert: false,
            notes: 'hijacked',
        },
    ];

    test('legacy route ignores a date id from another event', async () => {
        const ed = await apiFor('editor');
        const res = await ed.post(`/wp-json/soli_event/v1/events/${own}`, { data: hijack() });
        expect(res.status()).toBeLessThan(500);
        await ed.dispose();
        expect(await datesOf(victim)).toEqual([victimDate]);
    });

    test('editor save (transport meta) ignores a date id from another event', async () => {
        const ed = await apiFor('editor');
        const res = await ed.post(`/wp-json/wp/v2/soli_event/${own}`, {
            data: { meta: { soli_event_dates: JSON.stringify(hijack()) } },
        });
        expect(res.ok()).toBeTruthy();
        await ed.dispose();
        expect(await datesOf(victim)).toEqual([victimDate]);
    });
});
