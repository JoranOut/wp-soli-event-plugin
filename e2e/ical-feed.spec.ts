/**
 * Public iCal feed at /ical (RFC 5545 VCALENDAR). Exports PUBLIC upcoming dates
 * only — PRIVATE, workflow-state (PENDING_APPROVAL/PLANNED/OPTION), past, and
 * non-published events must never leak into the exported calendar.
 * ?categorie=<slug|id> (alias ?category=) filters by category.
 *
 * Only events in an orchestra category (under 'orkesten') are exported. The
 * seeder tags the visibility catalogue with one, so within the catalogue an
 * event appears iff it has >=1 PUBLIC upcoming date: exactly the
 * `archiveListable` condition, reused here as the source of truth.
 */
import { test, expect } from '@wordpress/e2e-test-utils-playwright';
import { apiFor } from './fixtures/roles';
import { archiveListable, title, type CatalogueKey } from './fixtures/catalogue';

async function feed(query = ''): Promise<{ status: number; headers: Record<string, string>; body: string }> {
    const api = await apiFor('anonymous');
    const res = await api.get(`/ical${query}`); // request context follows /ical -> /ical/
    const body = await res.text();
    const headers = res.headers();
    await api.dispose();
    return { status: res.status(), headers, body };
}

const summaries = (body: string) =>
    body
        .split(/\r?\n/)
        .filter((l) => l.startsWith('SUMMARY:'))
        .map((l) => l.slice('SUMMARY:'.length));

const countExact = (body: string, t: string) => summaries(body).filter((s) => s === t).length;

// nc-* are category-isolated fixtures, not part of the standard matrix.
const t = (key: string) => title(key as CatalogueKey);

let catIcalAId = 0;
let catIcalBId = 0;

test.beforeAll(async () => {
    const api = await apiFor('anonymous');
    catIcalAId = (await (await api.get('/wp-json/wp/v2/categories?slug=viz-ical-a')).json())[0]?.id;
    catIcalBId = (await (await api.get('/wp-json/wp/v2/categories?slug=viz-ical-b')).json())[0]?.id;
    await api.dispose();
    expect(catIcalAId, 'viz-ical-a id').toBeTruthy();
    expect(catIcalBId, 'viz-ical-b id').toBeTruthy();
});

test.describe('iCal feed — envelope & headers', () => {
    test('serves a valid VCALENDAR as text/calendar with a filename', async () => {
        const { status, headers, body } = await feed();
        expect(status).toBe(200);
        expect(headers['content-type']).toContain('text/calendar');
        expect(headers['content-disposition'] || '').toContain('.ics');
        expect(body).toContain('BEGIN:VCALENDAR');
        expect(body).toContain('VERSION:2.0');
        expect(body).toContain('PRODID:');
        expect(body.trimEnd().endsWith('END:VCALENDAR')).toBeTruthy();
    });
});

test.describe('iCal feed — status / post-status / time matrix', () => {
    // Covers PUBLIC vs PRIVATE/PENDING_APPROVAL/PLANNED/OPTION, publish vs
    // draft/pending/private/future, and future vs past — one assertion per cell.
    test('an event is exported iff it has a PUBLIC upcoming date', async () => {
        const { body } = await feed();
        const present = summaries(body);
        for (const key of Object.keys(archiveListable) as CatalogueKey[]) {
            const shouldExport = archiveListable[key];
            expect(
                present.includes(title(key)),
                `${title(key)} should ${shouldExport ? 'be' : 'NOT be'} in the feed`
            ).toBe(shouldExport);
        }
    });

    test('PRIVATE dates never leak — not even masked as "private"', async () => {
        const { body } = await feed();
        const present = summaries(body);
        expect(present).not.toContain(t('date-private'));
        expect(present).not.toContain(t('private-only'));
        expect(present).not.toContain('private'); // no masked placeholder
    });

    test('recurring events emit one VEVENT per PUBLIC date', async () => {
        const { body } = await feed();
        // recurring = 3 PUBLIC dates; recurring-mixed = 2 PUBLIC (+1 PRIVATE, +1 PLANNED excluded).
        expect(countExact(body, t('recurring'))).toBe(3);
        expect(countExact(body, t('recurring-mixed'))).toBe(2);
        // public-and-private has exactly one PUBLIC date -> one VEVENT.
        expect(countExact(body, t('public-and-private'))).toBe(1);
    });
});

test.describe('iCal feed — VEVENT structure', () => {
    test('each VEVENT has UID, UTC timestamps, SUMMARY, LOCATION and URL', async () => {
        const { body } = await feed('?categorie=viz-ical-a'); // small, deterministic set
        const blocks = body.split('BEGIN:VEVENT').slice(1).map((b) => b.split('END:VEVENT')[0]);
        expect(blocks.length).toBeGreaterThan(0);
        for (const b of blocks) {
            expect(b).toMatch(/UID:.+@soli\.nl/);
            expect(b).toMatch(/DTSTAMP:\d{8}T\d{6}Z/);
            expect(b).toMatch(/DTSTART:\d{8}T\d{6}Z/);
            expect(b).toMatch(/DTEND:\d{8}T\d{6}Z/);
            expect(b).toMatch(/SUMMARY:.+/);
            expect(b).toMatch(/LOCATION:.+/);
            expect(b).toMatch(/URL:http.+\/evenement\//);
        }
    });
});

test.describe('iCal feed — orchestra scope', () => {
    test('a PUBLIC concert outside every orchestra is never exported', async () => {
        for (const query of ['', '?concerten=1', '?soort=concerten', '?categorie=viz-nc', '?concerten=1&categorie=viz-nc']) {
            const s = summaries((await feed(query)).body);
            expect(s, query || 'bare feed').not.toContain(t('ical-no-orkest'));
        }
    });

    test('a non-orchestra category yields an empty calendar', async () => {
        const { status, body } = await feed('?categorie=viz-nc');
        expect(status).toBe(200);
        expect(body).toContain('BEGIN:VCALENDAR');
        expect(body).not.toContain('BEGIN:VEVENT');
    });

    test('the bare feed holds orchestra events only', async () => {
        const s = summaries((await feed()).body);
        expect(s).toContain(t('ical-a-concert'));
        expect(s).toContain(t('ork-a'));
        expect(s).not.toContain(t('nc-concert')); // viz-nc only
        expect(s).not.toContain(t('nc2-public')); // viz-nc2 only
    });
});

test.describe('iCal feed — category filtering', () => {
    test('?categorie=<slug> returns only that category', async () => {
        const s = summaries((await feed('?categorie=viz-ical-a')).body);
        expect(s.sort()).toEqual([t('ical-a-early'), t('ical-a-concert')].sort());
    });

    test('?categorie=<numeric id> matches the slug result', async () => {
        const bySlug = summaries((await feed('?categorie=viz-ical-a')).body).sort();
        const byId = summaries((await feed(`?categorie=${catIcalAId}`)).body).sort();
        expect(byId).toEqual(bySlug);
    });

    test('?category= alias works', async () => {
        const s = summaries((await feed('?category=viz-ical-a')).body);
        expect(s).toContain(t('ical-a-early'));
        expect(s).toContain(t('ical-a-concert'));
    });

    test('category filtering still excludes non-PUBLIC (private-only category -> empty)', async () => {
        // viz-ical-priv contains a single PRIVATE concert; the feed must stay empty.
        const { status, body } = await feed('?categorie=viz-ical-priv');
        expect(status).toBe(200);
        expect(body).toContain('BEGIN:VCALENDAR');
        expect(body).not.toContain('BEGIN:VEVENT');
    });

    test('unknown category yields an empty calendar', async () => {
        const { status, body } = await feed('?categorie=this-category-does-not-exist');
        expect(status).toBe(200);
        expect(body).toContain('BEGIN:VCALENDAR');
        expect(body).not.toContain('BEGIN:VEVENT');
    });

    test('comma-separated categories are OR-combined (slugs)', async () => {
        const s = summaries((await feed('?categorie=viz-ical-a,viz-ical-b')).body);
        expect(s).toContain(t('ical-a-early'));
        expect(s).toContain(t('ical-a-concert'));
        expect(s).toContain(t('ical-b-concert'));
        expect(s).not.toContain(title('date-public')); // viz-ork-feed, not requested
    });

    test('comma-separated categories mix slug and numeric id', async () => {
        const s = summaries((await feed(`?categorie=viz-ical-a,${catIcalBId}`)).body);
        expect(s).toContain(t('ical-a-early'));
        expect(s).toContain(t('ical-b-concert'));
    });

    test('unknown entries in the list are dropped, known ones still apply', async () => {
        const s = summaries((await feed('?categorie=viz-ical-b,this-does-not-exist')).body);
        expect(s).toEqual([t('ical-b-concert')]);
    });
});

test.describe('iCal feed — concerts filter', () => {
    test('?concerten=1 exports only concert-flagged dates', async () => {
        const s = summaries((await feed('?concerten=1')).body);
        expect(s).toContain(title('concert'));
        expect(s).toContain(t('ical-a-concert'));
        expect(s).toContain(t('ical-b-concert'));
        expect(s).not.toContain(t('ical-a-early')); // not a concert
        expect(s).not.toContain(title('date-public')); // not a concert
    });

    test('?concerts=1 alias works', async () => {
        const s = summaries((await feed('?concerts=1')).body);
        expect(s).toContain(title('concert'));
        expect(s).not.toContain(title('date-public'));
    });

    test('concerts OR category are unioned', async () => {
        // concerts OR viz-ical-a -> every concert PLUS the non-concert viz-ical-a date.
        const s = summaries((await feed('?concerten=1&categorie=viz-ical-a')).body);
        expect(s).toContain(title('concert'));
        expect(s).toContain(t('ical-b-concert'));
        expect(s).toContain(t('ical-a-early'));
        expect(s).not.toContain(title('date-public'));
    });

    test('a falsy concerten value does not restrict', async () => {
        const s = summaries((await feed('?concerten=0')).body);
        expect(s).toContain(title('concert'));
        expect(s).toContain(title('date-public'));
    });
});

test.describe('iCal feed — kind filter (?soort=)', () => {
    test('?soort=concerten exports only concert-flagged dates', async () => {
        const s = summaries((await feed('?soort=concerten')).body);
        expect(s).toContain(title('concert'));
        expect(s).toContain(t('ical-a-concert'));
        expect(s).not.toContain(t('ical-a-early'));
        expect(s).not.toContain(title('date-public'));
    });

    test('kind is AND-combined with the category filter', async () => {
        const s = summaries((await feed('?soort=concerten&categorie=viz-ical-a')).body);
        expect(s).toEqual([t('ical-a-concert')]);
    });

    test('kind still exports PUBLIC dates only', async () => {
        const s = summaries((await feed('?soort=concerten&categorie=viz-ical-priv')).body);
        expect(s).toEqual([]);
    });

    test('an unknown kind does not restrict', async () => {
        const s = summaries((await feed('?soort=repetities')).body);
        expect(s).toContain(title('concert'));
        expect(s).toContain(title('date-public'));
    });

    test('the calendar name reflects the selection', async () => {
        const { body } = await feed('?soort=concerten&categorie=viz-ical-a');
        expect(body).toMatch(/X-WR-CALNAME:.*\(Concerts: VIZ iCal A\)/);
    });
});
