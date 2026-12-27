/**
 * Front-end for the calendar-subscribe block: a three-step dialog (what /
 * which orchestras / how) that builds the /ical subscribe URL. Any link to
 * #agenda-abonneren opens it, also on page load. Plain DOM; labels come
 * pre-translated from PHP.
 */

const STEPS = 3;

function selection(root) {
    const kindInput = root.querySelector('.soli-cal-subscribe__kind:checked');
    const kind = kindInput ? kindInput.value : '';
    const cats = Array.from(root.querySelectorAll('.soli-cal-subscribe__cat:checked'));
    return { kind, kindInput, cats };
}

function buildQuery(kind, slugs) {
    const params = [];
    if (kind === 'concerts') params.push('soort=concerten');
    if (slugs.length) params.push('categorie=' + slugs.map(encodeURIComponent).join(','));
    return params.length ? '?' + params.join('&') : '';
}

function labelText(input) {
    const label = input.closest('label');
    const el = label && (label.querySelector('strong') || label.querySelector('span'));
    return el ? el.textContent.trim() : input.value;
}

function sync(root) {
    const dialog = root.querySelector('.soli-cal-subscribe__dialog');
    const { kind, kindInput, cats } = selection(root);
    const url = (root.dataset.base || '') + buildQuery(kind, cats.map((c) => c.value));
    const webcal = url.replace(/^https?:\/\//i, 'webcal://');
    const name = root.dataset.calName || '';

    const hrefs = {
        apple: webcal,
        google: 'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(webcal),
        outlook: 'https://outlook.live.com/calendar/0/addfromweb?url=' + encodeURIComponent(url) + '&name=' + encodeURIComponent(name),
        download: url,
    };
    Object.keys(hrefs).forEach((method) => {
        const el = root.querySelector('.soli-cal-subscribe__method[data-method="' + method + '"]');
        if (el) el.setAttribute('href', hrefs[method]);
    });

    const urlInput = root.querySelector('.soli-cal-subscribe__url');
    if (urlInput) urlInput.value = url;

    const summary = root.querySelector('.soli-cal-subscribe__summary-value');
    if (summary) {
        const who = cats.length
            ? cats.map(labelText).join(', ')
            : (dialog.dataset.everythingLabel || '');
        summary.textContent = (kindInput ? labelText(kindInput) : '') + ' · ' + who;
    }

    root.dataset.currentUrl = url;
}

function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    }
    legacyCopy(text);
    return Promise.resolve();
}

function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* no-op */ }
    document.body.removeChild(ta);
}

function initBlock(root) {
    const dialog = root.querySelector('.soli-cal-subscribe__dialog');
    if (!dialog || typeof dialog.showModal !== 'function') return;

    const steps = dialog.querySelectorAll('.soli-cal-subscribe__step');
    const progress = dialog.querySelectorAll('.soli-cal-subscribe__progress li');
    const stepLabel = dialog.querySelector('.soli-cal-subscribe__step-label');
    const back = dialog.querySelector('.soli-cal-subscribe__back');
    const next = dialog.querySelector('.soli-cal-subscribe__next');
    const done = dialog.querySelector('.soli-cal-subscribe__done');
    const copied = dialog.querySelector('.soli-cal-subscribe__copied');
    const all = dialog.querySelector('.soli-cal-subscribe__all');
    const cats = dialog.querySelectorAll('.soli-cal-subscribe__cat');
    let current = 1;

    function show(step) {
        current = Math.max(1, Math.min(STEPS, step));
        steps.forEach((el) => { el.hidden = Number(el.dataset.step) !== current; });
        progress.forEach((li, i) => {
            li.classList.toggle('is-active', i + 1 === current);
            li.classList.toggle('is-done', i + 1 < current);
        });
        if (stepLabel) {
            stepLabel.textContent = (dialog.dataset.stepLabel || '')
                .replace('%1$s', current)
                .replace('%2$s', STEPS);
        }
        back.hidden = current === 1;
        next.hidden = current === STEPS;
        done.hidden = current !== STEPS;
        sync(root);
    }

    function open() {
        show(1);
        if (!dialog.open) dialog.showModal();
        const first = dialog.querySelector('.soli-cal-subscribe__kind:checked') || dialog.querySelector('.soli-cal-subscribe__kind');
        if (first) first.focus();
    }

    root.soliOpenSubscribe = open;

    dialog.addEventListener('close', () => {
        if (window.location.hash === '#' + root.dataset.trigger && window.history.replaceState) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
    });
    // A click on the backdrop lands on the dialog element itself.
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    dialog.querySelector('.soli-cal-subscribe__close').addEventListener('click', () => dialog.close());
    done.addEventListener('click', () => dialog.close());
    // Moving focus to the new heading tells screen readers the step changed.
    function go(step) {
        show(step);
        const heading = dialog.querySelector('.soli-cal-subscribe__step[data-step="' + current + '"] .soli-cal-subscribe__step-title');
        if (heading) heading.focus();
    }
    back.addEventListener('click', () => go(current - 1));
    next.addEventListener('click', () => go(current + 1));

    dialog.querySelectorAll('.soli-cal-subscribe__kind').forEach((input) => {
        input.addEventListener('change', () => sync(root));
    });

    // "All" and the individual orchestras exclude each other; nothing ticked means all.
    cats.forEach((box) => {
        box.addEventListener('change', () => {
            all.checked = !dialog.querySelector('.soli-cal-subscribe__cat:checked');
            sync(root);
        });
    });
    all.addEventListener('change', () => {
        if (all.checked) cats.forEach((box) => { box.checked = false; });
        else if (!dialog.querySelector('.soli-cal-subscribe__cat:checked')) all.checked = true;
        sync(root);
    });

    const search = dialog.querySelector('.soli-cal-subscribe__search');
    const noMatch = dialog.querySelector('.soli-cal-subscribe__no-match');
    if (search) {
        search.addEventListener('input', () => {
            const query = search.value.trim().toLowerCase();
            let visible = 0;
            cats.forEach((box) => {
                const label = box.closest('.soli-cal-subscribe__pick');
                const match = label.textContent.toLowerCase().indexOf(query) !== -1;
                label.hidden = !match;
                if (match) visible++;
            });
            if (noMatch) noMatch.hidden = visible > 0;
        });
    }

    dialog.querySelectorAll('.soli-cal-subscribe__method').forEach((el) => {
        el.addEventListener('click', () => {
            const method = el.dataset.method;
            if (method === 'copy') {
                const title = el.querySelector('.soli-cal-subscribe__method-title');
                const original = title.textContent;
                copyText(root.dataset.currentUrl || '').then(() => {
                    title.textContent = el.dataset.copiedLabel || original;
                    el.classList.add('is-copied');
                    if (copied) copied.textContent = el.dataset.copiedLabel || '';
                    const input = dialog.querySelector('.soli-cal-subscribe__url');
                    if (input) input.select();
                    window.setTimeout(() => {
                        title.textContent = original;
                        el.classList.remove('is-copied');
                        if (copied) copied.textContent = '';
                    }, 2000);
                });
            }
        });
    });

    sync(root);
}

function rootFor(link, roots) {
    return link.closest('.soli-cal-subscribe') || roots[0];
}

document.addEventListener('DOMContentLoaded', () => {
    const roots = Array.from(document.querySelectorAll('.soli-cal-subscribe'));
    roots.forEach(initBlock);
    if (!roots.length) return;

    const hash = '#' + (roots[0].dataset.trigger || 'agenda-abonneren');

    document.addEventListener('click', (e) => {
        const link = e.target.closest('a[href]');
        if (!link || link.hash !== hash) return;
        if (link.pathname !== window.location.pathname || link.host !== window.location.host) return;
        const root = rootFor(link, roots);
        if (!root.soliOpenSubscribe) return;
        e.preventDefault();
        root.soliOpenSubscribe();
    });

    if (window.location.hash === hash && roots[0].soliOpenSubscribe) {
        roots[0].soliOpenSubscribe();
    }
});
