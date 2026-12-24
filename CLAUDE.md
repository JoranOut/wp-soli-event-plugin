# wp-soli-event-plugin

Recurring event management for Soli: concerts, rehearsals, and performances. Events are a custom post
type (`soli_event`) whose recurrence dates live in a dedicated `wp_event_dates` table (one row per date),
surfaced through REST, Gutenberg blocks, an FSE single-event template, and admin screens.

## Data model

- **Post type** `soli_event` (`public`, `has_archive`, rewrite slug `evenement`), standard `category` taxonomy.
- **`wp_event_dates`** (`EventsDatesTableHandler`): one row per date — `start_date`, `end_date`, `location`,
  `rooms`, `status`, `notes`, `admin_notes`, `is_concert`.
- **`wp_event_location`** (`LocationTableHandler`): named external venues.
- **Change log** (`EventsLogTableHandler`): session-aggregated before/after diffs of date edits.

### Event-date `status`

`PUBLIC`, `PRIVATE`, `PENDING_APPROVAL`, `PLANNED`, `CANCELLED`. Note the JS default in `inc/values.js` is
historically `OPTION` (an alias for the "not-yet-scheduled" state); treat `OPTION` and `PLANNED` identically —
both are non-public workflow states. `CANCELLED` is handled the same way: editors still see the date in the
create-event block, but it never appears on a public surface, in `/ical` or in the building feed. Compare
status values case-sensitively as UPPERCASE.

## Event visibility policy (authoritative)

All visibility decisions go through **`EventVisibility`** (`events/lib/event_visibility.php`) — the single
source of truth. Do not re-implement status filtering or title masking inline; extend the helper.

**Axes:** post status (public read requires `publish`), event-date status, viewer role, past/future.

### Public feeds — list, calendar, event-dates, concert-hero, next-concert, archive, site search

- Show **PUBLIC + PRIVATE dates only**, for **every** viewer (anonymous, subscriber, editor, admin).
- Workflow states (`PENDING_APPROVAL`, `PLANNED`, `OPTION`) **never** appear on a public feed — not even to
  editors (they manage those in wp-admin / the create-event block, and read them via `GET /events/{id}`).
- **PRIVATE title masking is login-aware:** masked to `private` for not-logged-in visitors; shown in full to
  any logged-in user. Implemented via `EventVisibility::titleSelectExpr()` (SQL) and `maskTitle()` (PHP).
  A masked row also loses everything else that names the event: `EventVisibility::maskRow()` blanks
  `post_name` (the slug repeats the title), `guid`, `notes`, `post_excerpt`, the featured image and
  `post_author`. Rooms, location and times stay, because the calendar and the reservation strip need them.
  The list and calendar render no link for a row without `guid`; next-concert and concert-hero render no
  link, excerpt or orchestra for a masked concert.
- **Time:** list / concert-hero / next-concert / event-dates show future dates; calendar / archive / search
  show any date in range (past included for the calendar).
- **Archive + site search** additionally require the event to have **≥1 PUBLIC future date** (non-editors);
  enforced in `post_type_query.php` with a `post_type`-conditional `EXISTS` so mixed-type searches are safe.

### Single event page

A not-logged-in visitor opening an event with **no PUBLIC date** gets **HTTP 403**
(`template_redirect` guard in `single_event_template.php`). Logged-in users may view it. The core REST
controller applies the same rule (`rest_prepare_soli_event` in `post_type.php`), so
`/wp/v2/soli_event/{id}` answers 401 to visitors for such an event. Both go through
`EventVisibility::visitorMayReadEvent()`.

### iCal feed — `/ical`

Public calendar export (`events/lib/ical_feed.php`, RFC 5545 VCALENDAR, `text/calendar`). Exports **PUBLIC
upcoming dates only** — PRIVATE and workflow-state dates are never included (stricter than on-site feeds: an
export must not leak private events even masked). It also exports **only events in an orchestra category**
(any category under `orkesten`, via `OrkestenCategories::ids()`), whatever the query asks, so no link gives
the whole agenda: rentals and other activities without an orchestra stay out, even when PUBLIC. A site
without an `orkesten` parent gets an empty calendar. Filter with `?categorie=<slug|id>` (alias `?category=`),
which also accepts a comma-separated list (OR: an event matches if it is in any listed category); unknown
entries are dropped and a request of only-unknowns returns an empty calendar. Filter to concerts with
`?concerten=1` (alias `?concerts=1`, matches dates flagged `is_concert`), **OR-combined** with the category
filter — e.g. `?concerten=1&categorie=harmonie` exports concert dates OR Harmonie dates. The concerts flag is
always a valid condition, so it never triggers the empty-calendar case. `?soort=concerten`
(alias `concerts`) narrows to `is_concert = 1` and is **AND-combined** with the rest:
`?soort=concerten&categorie=harmonie` is Harmonie's concerts. Unknown values are ignored. There is no
rehearsal filter: no date carries a rehearsal flag, and "not a concert" also covers workshops and meetings. The
calendar subscribe dialog only emits `soort` + `categorie`; `concerten=1` stays for existing subscriptions.
`X-WR-CALNAME` names the selection, e.g. `Soli - Agenda (Concerten: Harmonie)`. No authenticated/per-user variant.
Registered via a rewrite rule (`^ical/?$`), flushed on activation and once per `ICAL_REWRITE_VERSION` bump.
`/ical` 301-redirects to `/ical/` (WP trailing-slash canonical). Data via
`EventsDatesTableHandler::getPublicFutureDatesForFeed($category_ids, $concerts_only, $kind, $scope_ids)`.
The seeder tags the visibility catalogue with `viz-ork-feed` so the feed matrix still covers it; the filter
tests use `viz-ical-a` / `viz-ical-b` / `viz-ical-priv`, and `ical-no-orkest` is a PUBLIC concert outside
every orchestra that must never appear.

### Building feed — `/ical/gebouw?token=…`

Second export in the same file, meant for heating control in the Muziekcentrum (e.g. Home Assistant's
Remote Calendar). It is the one deliberate exception to "exports are PUBLIC only": it carries upcoming
**PUBLIC and PRIVATE** dates with **real titles**, which is why it sits behind a secret token rather than
being public. Workflow states (`PENDING_APPROVAL` / `PLANNED` / `OPTION`) and `CANCELLED` stay out.

- Only dates without an external `location` (internal dates). `LOCATION` reads `Muziekcentrum Soli - <rooms>`
  in building order; an internal date without rooms reads plain `Muziekcentrum Soli`.
- `?zaal=<room slug>[,…]` keeps dates booking any of those rooms (slugs from `SOLI_ROOM_SLUGS`); dates
  without rooms then drop out. Only-unknown slugs return an empty calendar, like `?categorie=`.
- The token is the option `soli_event_building_feed_token`, created on first view of **Settings > Soli Event
  Settings**, which shows the full URL and a "Create new link" button (admin-post, nonced,
  `manage_options`). A missing or wrong token gets a 403. No token stored yet means every request is refused.
- Emits `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` of 15 minutes and `X-Robots-Tag: noindex`.
- Data via `EventsDatesTableHandler::getBuildingFutureDatesForFeed($room_slugs)`. The seeder fixes the token
  to `viz-building-token`; spec in `e2e/ical-building-feed.spec.ts`.

### Calendar orchestra filter

The event-view-calendar block shows an "All orchestras" multi-select listing every category under the
`orkesten` parent (`OrkestenCategories::terms()`, via `GET /soli_event/v1/orkesten-categories`). Nothing
ticked means no filter; otherwise a date shows when its event is in any ticked category. Filtering is
client-side: `GET /events?start_date&end_date` returns `category_ids` per row. The block attribute
`show_category_filter` defaults to on (PHP treats a missing attribute as on); the admin Calendar View always
shows it. A site without an `orkesten` parent renders no dropdown. Spec: `e2e/calendar-category-filter.spec.ts`.

### calendar-subscribe block (`soli/calendar-subscribe`)

Promo section plus subscribe dialog (`events/blocks/calendar-subscribe/`). The promo is **inner blocks**
(core group, columns, heading, paragraphs, a benefits list and a button), inserted from a template so editors
rewrite and restyle it like any other content; `save` stores only `<InnerBlocks.Content />`, PHP renders the
rest. Any link whose hash is `#agenda-abonneren` on the same page opens the dialog (the template's button
uses it, and `/agenda/#agenda-abonneren` opens it on load; closing drops the hash). A link inside a block opens
that block's dialog, any other link the first one on the page.

The dialog (`<dialog>` with `showModal()`, plain DOM in `src/frontend.js`) has three steps:

1. **What:** everything or concerts (`?soort=concerten`, see the iCal section).
2. **Which orchestras:** categories under `orkesten` used by published events. "All orchestras and
   groups" and the individual picks exclude each other; nothing picked sends no `categorie`, and the feed's
   orchestra scope then gives every orchestra's events. A search box appears above 8 options.
3. **How:** Apple (`webcal://`), Google (`calendar.google.com/calendar/render?cid=<webcal>`), Outlook
   (`outlook.live.com/calendar/0/addfromweb?url=…&name=…`), copy link, download `.ics`, plus the URL itself.

Attributes: `dialogTitle`, `defaultKind` (`''|concerts`) and `defaultCategories` (slugs) set the
pre-selection. `heading`, `description` and `defaultConcerts` are legacy: a block saved before the promo
existed has no inner blocks, so PHP renders a small fallback promo from `heading`/`description` with the
same `#agenda-abonneren` button, and `defaultConcerts` maps to `defaultKind: concerts`. Opening such a block
in the editor fills in the template, seeded with the old heading and description. Spec:
`e2e/calendar-subscribe.spec.ts`.

### event-location-map block (`soli/event-location-map`)

Map card on the single event page (`events/blocks/event-location-map/`, shipped in the FSE template's
aside) showing the venue of the current event date: the `?event=<date id>` date when the visitor followed
the upcoming-dates list, otherwise the next upcoming date. Dates come from
`EventsDatesTableHandler::getUpcomingDatesForEvent()`, so viewer visibility (F1) applies — a workflow-state
date id in the URL never resolves for public viewers. The front end renders Leaflet + OpenStreetMap tiles
(`src/frontend.js`, Leaflet bundled, marker = `inc/assets/img/icons/pin-1.svg` — no API key); the editor
previews via an OSM embed iframe (hidden `isPreview` attribute) because ServerSideRender HTML cannot run
scripts. Coordinates come from `LocationGeocoder` (`events/lib/location_geocoder.php`): the free-text
`wp_event_location.address` (fallback: name) is geocoded once via Nominatim and cached on the row
(`latitude` / `longitude` / `geocoded_address` — an address edit invalidates the cache and re-geocodes);
failures back off via a 6h transient, and the `soli_event_pre_geocode` filter can stub or replace the
provider (tests seed coordinates directly instead). No upcoming date, no location on the shown date, a
failed geocode, or no `soli_event` context at all (site editor / non-event page) → the front end renders
nothing and editors see an explanatory note. Internal dates (rooms booked, no external location) fall back
to the block's **home venue** (`homeName` / `homeAddress` attributes, default "Muziekcentrum, Kerkpad 83,
Santpoort-Noord"); row-less venues cache their geocode in a `soli_event_geocode_<md5>` option instead of a
location row. A date with neither location nor rooms stays hidden.

### my-groups block (`soli/my-groups`)

"Mijn orkesten" panel for the members page (`events/blocks/my-groups/`, ported from the theme's
`page-mijn-pagina` pattern): the logged-in member's groups, each with its next upcoming event. Group
membership comes from the **SSO assignments** the wp-soli-oidc-client-plugin syncs at login (user meta
`soli_oidc_assignments`, written by laravel-soli-administration's `assignments` claim); each entry carries
a numeric `onderdeel_id` plus the group's `onderdeel` name and `onderdeel_slug`. Categories resolve two
ways, merged: automatically when the category slug equals `onderdeel_slug`, or via a term-meta field on
the category add/edit screens (`soli_event_onderdeel_id`) for categories whose slug differs
(`events/lib/category_onderdeel.php` — also exposes the `soli_event_user_onderdeel_ids` and
`soli_event_user_onderdeel_slugs` filters). Per matched
category the row shows the next visible date via `getNextConcert(only_concerts=false, category_id)`, so
workflow-state dates never surface (F1); rows sort soonest-first, groups without an upcoming date last with
a "no upcoming events" label. A row links to its next event's single page; a group without an upcoming
event stays unlinked. Anonymous visitors, members without assignments, and
unmapped groups render nothing on the front end; editors see an explanatory note (ServerSideRender previews
with the *editing* user's assignments). Markup reuses the theme's `.soli-flat-panel` / `.soli-orkesten-list`
class names so the theme restyles it; the block ships equivalent scoped fallback styles (calendar glyph
inlined; the theme's `--soli-ic` wins when set).

### Room reservation block (`soli/event-reservation-popup`)

Inline tool for outside renters (`events/blocks/event-reservation-popup/`). The block name still says
"popup" for backwards compatibility with saved content; it no longer opens one. A visitor adds one or more
requests (day, from/until, optionally ending on a later day) and picks rooms on a per-day strip that shows
occupancy from `GET /events?start_date&end_date`, one fetch per day. The strip shows rooms as "in use"
without event titles, and an overlap with a selected room is a warning, not a blocker. Output is a mailto
link and a copyable text; nothing is stored.

Block attributes, all optional and set in the editor sidebar: `recipient` (falls back to the
`soli_event_reservation_email` option and the `soli_event_reservation_recipient` filter), `subject`,
`template` (tokens `{reservations}`, `{note}`, `{name}`; an empty `{note}` drops its line) and
`notePlaceholder`. Empty texts fall back to the translated defaults in `src/lib/requests.js`, so an
unconfigured block follows the site language. Styling takes the soli.nl block theme's presets with the
same values as fallbacks. No MUI, FullCalendar or Bootstrap in this block. Spec: `e2e/reservation.spec.ts`.

### Cancellation link (`soli/event-cancel-dates`)

Lets someone without an account, such as a renter, cancel dates of one event, so the invoice crosses them
out. Code in `events/lib/cancel_link.php` (`CancelLink`) and `events/blocks/event-cancel-dates/`.

- **The secret travels in the link, not in a page.** One page holds the block, which has no attributes;
  the visitor opens `<page>?token=<uuid>`. Storing the UUID as a block attribute was rejected: post content
  reaches sitemaps, search and the REST API. `CancelLink::pageUrl()` picks the first published page
  containing the block (filter `soli_event_cancel_page_url`).
- **The token** is a UUID v4 from `random_bytes()` (not `wp_generate_uuid4()`, which uses `mt_rand`), in
  protected post meta `_soli_event_cancel_token`: not registered for REST, hidden from Custom Fields. The
  **"Cancellation link"** document sidebar panel (`create-event/src/components/cancel-link-panel/`, via
  `registerPlugin`) turns it on, renews it and turns it off through `GET|POST /soli_event/v1/cancel-link/{id}`
  (`edit_post` on a `soli_event`). Renewing or turning it off kills the old link at once.
- **The page** is a FullCalendar month view (`src/components/cancel-calendar.js`) that looks like the
  calendar block: it imports that block's class hooks (`calendar-wrapper/soli-class-hooks.js`) and agenda
  skin (`calendar-wrapper.scss`) and wraps itself in `.soli-block-view-calendar`. Dates are `.soli-event`
  pills; a cancelled one is outlined and struck through. FullCalendar 7 reads `className` on an event, not
  `classNames`. One month at a time, limited to the event's first and last month. It opens on the first month from now with dates. Each date is a time chip that cancels or
  restores it. "Cancel whole day" / "Undo day" acts on every open date of that day; it is an all-day event that
  sorts first, because FullCalendar renders the day-number area `aria-hidden` and a button there would be
  invisible to screen readers. Weekdays the event never uses are hidden (`hiddenDays`). Phones (640px, the
  calendar block's breakpoint) get `listMonth`. PHP renders the dates and all strings into data
  attributes, so the script has no `wp-i18n`. A toast in the bottom right confirms each change for 5 seconds.
- **Texts:** the block attributes `intro`, `noLinkText` and `invalidText` (RichText, set in the editor)
  replace the intro above the calendar and the two link messages. Empty means the translated default,
  which `src/index.js` also shows as the placeholder; both sides use the same msgid.
- **Writes** go to `POST /soli_event/v1/cancel` with `{token, date_ids, cancelled}` (1 to 100 ids, one log
  entry per request). An id outside the event fails the whole request with 404; locked dates in a batch are
  skipped, and a request with only locked dates to change answers 409. The token sits in the body so it
  stays out of access logs; the front end sends no cookies. The response is `{dates: [...]}` with only id,
  start, end, `cancelled` and `locked`, with no notes, rooms or workflow status.
- **What the link holder may do:** cancel any date of the event, past or future, and restore a date they
  cancelled. Restoring brings back the status from before (`status_before_cancel`). A date an editor set
  to `CANCELLED` shows as a dashed chip ("Cancelled by Soli"), cannot be clicked and answers 409.
- **Headers:** the page sends `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex`
  and defines `DONOTCACHEPAGE` whenever the queried post contains the block.
- **Log:** changes land in the change log with user id 0, shown as "Cancellation link".

**Stale editor saves.** The editor sends every row of the event on save, also rows it loaded before the
link was used. Each external change bumps the row's `external_rev`; the editor round-trips it
(`event-mapper.js`), and `saveDate()` keeps the stored status when the incoming `external_rev` differs.
The rest of that row's edit still applies. A save that saw the latest change may set any status; a
non-`CANCELLED` status clears `status_before_cancel`, so the date stops being the link holder's to restore.

The two columns arrived with schema revision 2 (`SOLI_EVENT_SCHEMA_REVISION` in `migrations.php`), which
runs the migrations without a version bump. Bump the revision with every later table change.

**Invoice.** The dialog shows `CANCELLED` dates crossed out with a "Cancelled" label. The `.docx` keeps their
row, crossed out and marked "Geannuleerd", and leaves it out of every formula, so only the other rows count.

Spec: `e2e/cancel-link.spec.ts`.

### Hide in calendar

Per-event post meta `soli_event_hide_in_calendar` (boolean), set with the "Hide in calendar" checkbox in the
"Calendar" document sidebar panel (`create-event/src/components/hide-in-calendar-panel/`, registered with
`registerPlugin` so it shows even when the create-event block is missing). Meant for events with many dates,
such as weekly rehearsals. `GET /events?start_date&end_date` returns `hide_in_calendar` per row, and the calendar
block drops those dates in every view (month, week, day, list, phone list). The admin Calendar View passes `show-hidden-in-calendar` and shows everything. This is presentation only,
not visibility: the dates stay in every other feed. Spec: `e2e/hide-in-calendar.spec.ts`.

### Date list paging (create-event block)

An event with more than 20 dates shows 20 at a time in the block's date list
(`create-event/src/components/date-list/`, window logic in `date-window.js`). It opens on the next date
ending today or later; an event with only past dates opens on its last 20. "Show N earlier/later dates"
extends the window by 20, "Go to date" (an MUI `DatePicker`, like the rows) jumps to the first date ending on or after the chosen day,
"Upcoming" goes back to the opening page, "Show all" shows everything. Hidden dates stay in the events context and are
saved like the rest; only rendering is paged. Copying a date grows the window by one so the copy appears
next to its source. A row whose edit sorts it outside the window stays on screen (pinned by state index)
until the window moves or a row is added or deleted. Rows carry `data-date-id`, and rows are memoised, so an
edit re-renders one row. Spec: `e2e/create-event-many-dates.spec.ts`.

**Edit link from the Calendar View.** The admin Calendar View's event popup has an "Edit" link next to
"View event" when the viewer may edit that event: `GET /events?start_date&end_date` returns `can_edit` per row
(`edit_post`, false for anonymous visitors), and only the admin page passes `data-edit-url`, so the public
block never shows it. The link is `post.php?post=<id>&action=edit&soli_event_date=<date id>`; the date list
opens on that date, highlights the row and fills "Go to date". The block reads the parameter when its script
loads, because the editor rewrites the URL before the list mounts. Dates split per room carry the row id as
`date_id`, because their FullCalendar id is `<id>.<room index>`. An unknown id falls back to the default page.
Spec: `e2e/admin-calendar-edit-link.spec.ts`.

### Invoice dialog ("Invoice this event")

Editor-only surface belonging to the create-event block
(`events/blocks/create-event/src/components/invoice-button/`), reachable from two places once the event has
at least one date: an icon button in the **editor header** (left of Publish/Save) and a button in the
**"Invoice" document sidebar panel**. The header has no public slot for a plain button - `PinnedItems` is
only reachable through `PluginSidebar`, which would replace the dialog with a sidebar - so
`useEditorHeaderSlot()` parks an own container in `.editor-header__settings` and portals the trigger into
it; if that markup ever disappears the button falls back into the block, so the feature is never lost. The
sidebar entry is the official `PluginDocumentSettingPanel` fill, rendered straight from the block tree (no
`registerPlugin`), which keeps both triggers inside the events context and therefore on **live, unsaved**
editor state.

The dialog lists the dates with a from/until range filter; the range defaults to the event's own first/last
date, so **every date starts selected** and the editor unticks what should not be invoiced. Durations are
measured **between whole minutes** (`durationInHours()`) because stored dates carry stray seconds - a
12:00-14:30 date must read 2,50 hours, not 2,48.

### Invoice document (`invoice-docx.js`)

Generating produces a `.docx` **client-side** (the `docx` npm package in the create-event workspace; no
server round-trip, no PHP dependency, so nothing is stored or exposed). Layout follows the Soli invoice
design: a deep-red "Factuur" heading with the Soli logo opposite it, an AAN / VAN address block, a Factuurnummer / Datum / Vervaldatum meta
block, the line table, and the totals. Values the repo does not know - the recipient, IBAN, KvK and VAT
numbers - are left as placeholders or fill-in blanks on purpose rather than invented.

The logo is inlined as base64 in `events/inc/assets/invoice-logo.js` (600x214 PNG, downscaled from the
8095x2892 original) rather than kept as an image file: `docx`'s `ImageRun` takes a base64 string directly,
so generating a document needs no network fetch and no webpack asset rule. The file's header comment
records how to regenerate it.

Palette and type live at the top of the file: accent `AA2A2A`, body `3F4A5A`, muted `8A94A6`, placeholder
`AEB6C4`, hairline `D8DCE4`. The face is **Trebuchet MS**, not the design's Nunito: Word silently
substitutes a font it cannot find, and only Office-bundled families are safe.

Everything numeric lives in **one table** - OMSCHRIJVING / AANTAL / PRIJS / BTW / BEDRAG plus the
Subtotaal, Btw and Totaal rows - wired together with **same-table cell reference fields** (`=B2*C2`,
`=(B2*C2+B3*C3)*D2/100`), so changing a price or the VAT percentage in Word and pressing F9 recalculates
every amount. Four rules keep that working, all learned by rendering the output:

- **Cell references only.** `SUM(ABOVE)` and bookmark references silently evaluate to **0** outside Word,
  so the totals reference cells, and never a cell that itself holds a field - subtotal, VAT and total are
  each rebuilt from the quantity and price cells rather than summing the amount column.
- **No merged cells in the table.** A merged label renumbers the row for formula purposes, so the value
  cell stops being addressable ("Expression is faulty"). The totals rows keep all five cells; the three
  leading ones are simply empty and borderless, which reads as the design's right-aligned totals block.
- **Bare numbers in referenced cells.** A "€" or "%" makes the cell unparseable, so AANTAL, PRIJS and BTW
  hold plain numbers and the unit sits in the column header (`PRIJS (€)`, `BTW (%)`). Only the BEDRAG cells
  and the totals - which nothing references - carry a "€", through the field's numeric picture.
- **`SimpleField` takes no run options.** The totals amounts therefore keep the document default weight;
  only the "Totaal" label is bold.

Widths are explicit **twips** (`WidthType.DXA`, A4 minus 2 cm margins): a percentage width serialises as
`w:w="100%"`, which Word falls back to a near-zero auto width. The document also pins its language to
**nl-NL** (`docDefaults`) because the comma decimals in those fields are parsed by run language - with an
English default `50,00` recalculates as 5000.

**The document is written in Dutch literals, not msgids.** An invoice is an outgoing artefact for a Dutch
counterparty: it must not flip to English because the editor who generated it has an English profile. The
*dialog* around it stays translatable in the normal way - only `invoice-docx.js` opts out, and it imports
no `__()` at all so the boundary stays obvious.

The VAT rate is chosen in the dialog from `VAT_PERCENTAGES` (0 / 9 / 21), exported by `invoice-docx.js` so
the dialog and the document cannot drift apart; `DEFAULT_VAT_PERCENTAGE` is 21, the Dutch standard rate,
and it is the default on both sides so a caller that omits the rate cannot silently produce a 0% invoice.
0% covers exempt and reverse-charge work, 9% the reduced rate.

### Editing / admin surfaces (role-aware exception)

- `GET /events/{id}` (used by the create-event block) answers only for a `soli_event` that is published or
  that the caller may `edit_post` (401/403 otherwise, 404 for an unknown id or another post type). Rows are
  filtered by viewer via `EventVisibility::filterVisibleRows()`: **editors see every status**, others see
  PUBLIC + PRIVATE only, with PRIVATE rows masked for visitors.
- `admin_notes` is returned/writable only with the `soli_event_admin_notes` capability (admins).
- `POST /events/{id}` requires `edit_post` on that `soli_event` (so contributors and authors only reach their
  own events) and refuses a body that is not an array of dates with a known status (400). Both write paths,
  this route and the `soli_event_dates` transport meta, ignore a date `id` that belongs to another event.
- `GET /events/future/{page}/{n}` clamps `page` to at least 1 and `n` to 1-100; `GET /events` refuses a
  reversed range or one longer than 366 days (400).
- The Events Calendar migration on the settings page runs through nonced `admin_post_` handlers
  (`manage_options`).
- `POST /location` (create) and `/location/search` require `edit_posts`;
  `POST /location/{id}` (update) requires `edit_others_posts` - see the Locations bullet below.
- The admin events list (`edit.php?post_type=soli_event`) shows all statuses to editors; its Future/All
  dropdown is a convenience filter (bypassed when a search term is active).
- **Locations are managed in wp-admin, not in the create-event block.** The block's location picker only
  *searches and creates* venues; editing and deleting happen on **Events > Locations**
  (`soli_event_locations`, `events/lib/locations_admin_page.php`): a classic admin-post form (nonced) with an
  add/edit panel and a list showing each venue's event-date count. Deleting is refused while any event date
  still points at the venue (no delete link is rendered, and the handler re-checks). The screen and the REST
  *update* route `POST /location/{id}` are gated on `SOLI_EVENT_LOCATIONS_CAP` = **`edit_others_posts`**
  (`event_capability.php`): a location is shared across other people's events, so changing one edits their
  events. Editors and administrators hold it; authors, who may still create a location via `POST /location`
  while scheduling, do not.
- **Admin page capabilities differ on purpose.** Log View (`soli_event_admin_log`) and Settings
  (`soli_event_settings`) are administrative and require `manage_options`. Calendar View
  (`soli_event_admin_view`) requires only **`publish_posts`**: it is a read-only view of events the holder
  can already reach, and the people who publish events - authors and editors - need it. `soli_event`
  registers with `capability_type => 'post'` and no `map_meta_cap`, so these are the standard post
  capabilities. `publish_posts` rather than `edit_posts` deliberately draws the line just below
  contributors, who hold `edit_posts` and may draft an event but not publish one. There is no
  `create_posts` primitive to gate on - for a `capability_type => 'post'` type it is a meta capability that
  maps back to `edit_posts`.

### Quick matrix (public list/calendar)

| date status | anonymous | logged-in (any role) |
|---|---|---|
| PUBLIC | full | full |
| PRIVATE | shown, title masked `private` | full title |
| PENDING_APPROVAL / PLANNED / OPTION / CANCELLED | hidden | hidden |

## Testing

E2E in `/e2e` (Playwright, TypeScript, wp-env). The visibility contract is locked by a seeded catalogue
(`e2e/fixtures/seed.php`) covering every post_status × date_status × time cell, per-role fixtures
(`e2e/fixtures/roles.ts` — anonymous/subscriber/editor/admin, with X-WP-Nonce replay for authenticated REST),
and one spec per surface. `e2e/global-setup.ts` seeds and mints storage states.

Gotchas:
- Role fixtures cover `anonymous` / `subscriber` / `editor` / `admin`, plus an `author` used only by the
  admin-page gating spec (`author` and `contributor` - the two sides of `publish_posts`). They are
  deliberately **not** part of the `Role` union: the public feeds key
  off logged-in rather than role, so adding it would demand an author column in every visibility matrix
  that means nothing. It lives in `AuthedUser` (`e2e/fixtures/catalogue.ts`) instead.
- Anonymous contexts **must** use an explicit empty storage state — manual `newContext()` calls otherwise
  inherit the config's admin `use.storageState` and are silently authenticated.
- The run env activates a **block theme** (`twentytwentyfive`) so the FSE single-event template renders, and
  sets `posts_per_page=100` for deterministic archive/search. Env locale is `en_US`, so specs assert English
  msgids for UI strings (room/location names are data and stay Dutch).
- The admin list table renders its primary column as a `<th>` from WP 7.1 and a `<td>` before it. Select
  it as `.column-title`, never `td.column-title`.
- The block bundle is **not** rebuilt by the test run. After editing anything under a block's `src/`, run
  `npm run build --workspace=<block>` first or the spec drives the previous bundle.
- `e2e/invoice.spec.ts` asserts the generated `.docx` by unzipping `word/document.xml` with the dependency-
  free reader in `e2e/docx-utils.ts`.

### WordPress 7.1: the iframed editor

From WP 7.1 the post editor renders block content inside the `editor-canvas`
iframe unconditionally; 6.9 renders it in the admin document. Three consequences,
all of them live in this repo.

- **Block styling.** MUI injects its runtime styles through Emotion, which
  defaults to the parent `wp-admin` document, so a block in the canvas rendered
  unstyled. `events/inc/editor-style-scope.js` resolves the document it is
  mounted in and pins both the Emotion cache and MUI's portal containers
  (`MuiPopper` / `MuiPopover` / `MuiModal` / `MuiDialog`) to it. Wrap any new
  MUI-rendering surface in it — including inside a `@wordpress/components`
  `Modal`, which portals into the *parent* document on every version.

- **Test locators.** `editorCanvas(page)` in `e2e/helpers.ts` returns the
  `frameLocator` on 7.1 and the `page` on 6.9. Block content and the post title
  go through it; editor chrome (header, sidebar, snackbars, WP `Modal`s) stays on
  `page`. It memoises per worker, so call it only with an editor open.

- **MUI date fields do not accept typing in the canvas.**
  `@mui/x-date-pickers` 7.x resolves focus with `getActiveElement(document)`
  against the *global* document
  (`internals/hooks/useField/useFieldV7TextField.js`). Inside the iframe the
  parent document's `activeElement` is the `<iframe>`, so the field decides it is
  not focused and drops every keystroke — keydown/beforeinput/input all fire and
  are ignored. **This is a live editor-facing defect on WP 7.1, not just a test
  problem.** Picking a date from the calendar popup works, so `pickDate()` in
  `e2e/helpers.ts` drives that path on both versions. The upstream fix is
  x-date-pickers v9, whose `getActiveElement(node)` goes through
  `ownerDocument(node)` — it needs `@mui/material` v7+, and this repo is on v5,
  so that upgrade is its own piece of work.

  Fields inside a WP `Modal` (the wizard, the time generator, the invoice
  dialog) are in the parent document and still accept typing.

Run: `npm run test:playwright`.
