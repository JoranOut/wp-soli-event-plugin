/**
 * calendar-subscribe block. A promo section of core blocks whose button
 * (href #agenda-abonneren) opens a three-step dialog: what (everything /
 * concerts), which orchestras, and how (Apple / Google / Outlook /
 * copy / download). The /ical query semantics are locked in ical-feed.spec.ts;
 * this proves the block emits the right URL for the selection.
 */
import { test, expect } from '@wordpress/e2e-test-utils-playwright';
import { pageFor } from './fixtures/roles';
import { title, type CatalogueKey } from './fixtures/catalogue';

async function createSubscribePage(
    { admin, page, editor }: { admin: any; page: any; editor: any },
    attributes: Record<string, unknown> = {}
): Promise<string> {
    await admin.createNewPost({ postType: 'page', title: `Subscribe ${Math.random().toString(36).slice(2, 8)}` });
    await editor.insertBlock({ name: 'soli/calendar-subscribe', attributes });
    await editor.publishPost();
    return page.evaluate(() => window.wp.data.select('core/editor').getPermalink());
}

test.describe('calendar-subscribe block', () => {
    test('inserts an editable promo of core blocks with a button to the dialog', async ({ admin, page, editor }) => {
        await admin.createNewPost({ postType: 'page', title: 'Subscribe template' });
        await editor.insertBlock({ name: 'soli/calendar-subscribe' });

        const inner = await page.evaluate(() => {
            const block = window.wp.data.select('core/block-editor').getBlocks()[0];
            const names: string[] = [];
            const walk = (b: any) => { names.push(b.name); b.innerBlocks.forEach(walk); };
            block.innerBlocks.forEach(walk);
            const button = names.includes('core/button')
                ? (function find(b: any): any {
                    if (b.name === 'core/button') return b;
                    for (const c of b.innerBlocks) { const f = find(c); if (f) return f; }
                    return null;
                })(block)
                : null;
            return { names, url: button?.attributes.url };
        });
        expect(inner.names).toEqual(expect.arrayContaining(['core/group', 'core/heading', 'core/paragraph', 'core/button', 'core/list']));
        expect(inner.url).toBe('#agenda-abonneren');
    });

    test('walks through the three steps and builds the URL', async ({ admin, page, editor, browser }) => {
        const permalink = await createSubscribePage({ admin, page, editor });

        const { context, page: anon } = await pageFor(browser, 'anonymous');
        await anon.goto(permalink);

        const block = anon.locator('.soli-cal-subscribe');
        const dialog = block.locator('.soli-cal-subscribe__dialog');
        await expect(dialog).toBeHidden();

        await block.getByRole('link', { name: 'Add to my calendar' }).click();
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('.soli-cal-subscribe__step-label')).toHaveText('Step 1 of 3');

        // Step 1: only two choices; pick concerts, then back to everything.
        await expect(dialog.locator('.soli-cal-subscribe__kind')).toHaveCount(2);
        await dialog.locator('label:has(.soli-cal-subscribe__kind[value="concerts"])').click();
        await dialog.locator('label:has(.soli-cal-subscribe__kind[value=""])').click();
        await dialog.getByRole('button', { name: /Next/ }).click();

        // Step 2: one orchestra; "all" unticks itself and comes back when nothing is left.
        await expect(dialog.locator('.soli-cal-subscribe__step-label')).toHaveText('Step 2 of 3');
        const all = dialog.locator('.soli-cal-subscribe__all');
        await expect(all).toBeChecked();
        // Only categories under the orkesten parent are offered.
        await expect(dialog.locator('.soli-cal-subscribe__cat[value="viz-nc"]')).toHaveCount(0);
        await dialog.locator('.soli-cal-subscribe__cat[value="viz-ork-a"]').check();
        await expect(all).not.toBeChecked();
        await dialog.getByRole('button', { name: /Next/ }).click();

        // Step 3: the methods carry the selection.
        await expect(dialog.locator('.soli-cal-subscribe__step-label')).toHaveText('Step 3 of 3');
        await expect(dialog.locator('.soli-cal-subscribe__summary-value')).toHaveText('Everything · VIZ Orkest A');
        const url = dialog.locator('.soli-cal-subscribe__url');
        await expect(url).toHaveValue(/\/ical\/\?categorie=viz-ork-a$/);
        await expect(dialog.locator('[data-method="apple"]')).toHaveAttribute('href', /^webcal:\/\/.*\/ical\/\?categorie=viz-ork-a$/);
        await expect(dialog.locator('[data-method="google"]')).toHaveAttribute('href', /^https:\/\/calendar\.google\.com\/calendar\/render\?cid=webcal%3A%2F%2F/);
        await expect(dialog.locator('[data-method="outlook"]')).toHaveAttribute('href', /^https:\/\/outlook\.live\.com\/calendar\/0\/addfromweb\?url=http/);
        await expect(dialog.locator('[data-method="download"]')).toHaveAttribute('href', /\/ical\/\?categorie=viz-ork-a$/);

        // Back to step 2, untick the orchestra: "all" returns and the filter drops.
        await dialog.getByRole('button', { name: /Back/ }).click();
        await dialog.locator('.soli-cal-subscribe__cat[value="viz-ork-a"]').uncheck();
        await expect(all).toBeChecked();
        await dialog.getByRole('button', { name: /Next/ }).click();
        await expect(url).toHaveValue(/\/ical\/$/);

        // The URL the dialog builds is a working feed.
        const feed = await anon.request.get(await url.inputValue());
        expect(feed.status()).toBe(200);
        expect(await feed.text()).toContain('SUMMARY:' + title('ork-a' as CatalogueKey));

        await dialog.getByRole('button', { name: 'Close' }).last().click();
        await expect(dialog).toBeHidden();

        await context.close();
    });

    test('opens from the URL hash with the editor defaults pre-selected', async ({ admin, page, editor, browser }) => {
        const permalink = await createSubscribePage(
            { admin, page, editor },
            { defaultKind: 'concerts', defaultCategories: ['viz-ork-b'] }
        );

        const { context, page: anon } = await pageFor(browser, 'anonymous');
        await anon.goto(permalink + '#agenda-abonneren');

        const dialog = anon.locator('.soli-cal-subscribe__dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('.soli-cal-subscribe__kind[value="concerts"]')).toBeChecked();
        await expect(dialog.locator('.soli-cal-subscribe__url')).toHaveValue(/\?soort=concerten&categorie=viz-ork-b$/);

        // Escape closes it and drops the hash, so a reload does not reopen it.
        await anon.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect.poll(() => new URL(anon.url()).hash).toBe('');

        await context.close();
    });

    test('a block saved before the promo existed still renders a working button', async ({ requestUtils, browser }) => {
        // Created over REST: opening it in the editor would fill in the promo template.
        const created = await requestUtils.createPage({
            title: 'Legacy subscribe',
            status: 'publish',
            content: '<!-- wp:soli/calendar-subscribe {"heading":"Old heading","defaultConcerts":true} /-->',
        });
        const permalink = created.link;

        const { context, page: anon } = await pageFor(browser, 'anonymous');
        await anon.goto(permalink);

        const block = anon.locator('.soli-cal-subscribe');
        await expect(block.locator('.soli-cal-subscribe__heading')).toHaveText('Old heading');
        await block.getByRole('link', { name: 'Add to my calendar' }).click();
        const dialog = block.locator('.soli-cal-subscribe__dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('.soli-cal-subscribe__kind[value="concerts"]')).toBeChecked();

        await context.close();
    });
});
