# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Outside renters: bands, choirs, families and organisations who want to hire a room in the Soli Muziekcentrum in Driehuis. Most visit once or a few times a year, arrive from a page on soli.nl, and are not logged in.

## Product Purpose
The reservation block lets a renter put together a room request: which rooms, on which days, from when to when, and see whether the building is already busy at that time. The result is an e-mail to Soli's public reservation address (mailto link) or a copied text. Success is a complete, unambiguous request in Soli's inbox without back-and-forth about dates or rooms.

## Positioning
It reads the association's own event calendar, so the renter sees real occupancy of the five rooms before asking, rather than filling in a blind contact form.

## Operating Context
- Rendered as a Gutenberg block (`soli/event-reservation-popup`) on a public soli.nl page, inline where the block is placed.
- Occupancy comes from the public REST endpoint `soli_event/v1/events?start_date&end_date`; events carry room slugs.
- Rooms (data, always Dutch): Grote zaal, Spiegelzaal, Garderobe, Studio 1, Studio 2. All five together read as "Hele gebouw".
- The recipient address is set per block in the editor sidebar, with a site option and a filter as fallback. Empty means the visitor fills in the addressee.

## Capabilities and Constraints
- Output stays an e-mail draft (mailto + copy text). Nothing is stored or submitted; no backend changes.
- Must support nl_NL and en_US through the `soli-event` text domain.
- The tool is a request, not a booking: availability shown is indicative and Soli confirms.

## Brand Commitments
Inherits the soli.nl block theme (`wp-soli-gutenberg-theme`): maroon, gold, cream/paper neutrals, Playfair Display / Source Serif 4 / sans, pill buttons. The old theme (`wp-theme-soli`) is still in maintenance, so the block must degrade gracefully when the theme's presets are absent.

## Product Principles
1. A first-time visitor finishes a request without instructions.
2. Show occupancy where the choice is made, not in a separate view.
3. The request text must be unambiguous: day, date, times, rooms.
4. Never imply a booking is confirmed.
