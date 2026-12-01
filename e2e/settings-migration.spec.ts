/**
 * The Events Calendar migration on Settings > Soli Event Settings runs through
 * nonced admin-post handlers (CSRF), never from a bare POST to the settings page.
 */
import { test, expect } from '@wordpress/e2e-test-utils-playwright';
import { apiFor } from './fixtures/roles';

const SETTINGS = '/wp-admin/options-general.php?page=soli_event_settings';

test('a bare POST to the settings page does not run the migration', async () => {
    const api = await apiFor('admin');
    const res = await api.post(SETTINGS, { form: { soli_event_continue_migration: 'Continue Migration' } });
    expect(await res.text()).not.toContain('Migration complete.');
    await api.dispose();
});

test('the admin-post handler refuses a request without a nonce', async () => {
    const api = await apiFor('admin');
    const res = await api.post('/wp-admin/admin-post.php', { form: { action: 'soli_event_run_migration' } });
    expect(res.status()).toBe(403);
    expect(await res.text()).not.toContain('Migration complete.');
    await api.dispose();
});

test('the admin-post handler refuses a user without manage_options', async () => {
    const api = await apiFor('editor');
    const res = await api.post('/wp-admin/admin-post.php', { form: { action: 'soli_event_run_migration' } });
    expect(res.status()).toBe(403);
    await api.dispose();
});

test('the two-step migration still works from the settings page', async ({ admin, page }) => {
    await admin.visitAdminPage('options-general.php', 'page=soli_event_settings');
    await page.getByRole('button', { name: 'Start Migration' }).click();
    await expect(page.getByText(/Found \d+ events and \d+ venues to migrate/)).toBeVisible();
    await page.getByRole('button', { name: 'Continue Migration' }).click();
    await expect(page.getByText('Migration complete.')).toBeVisible();
});
