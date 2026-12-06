/**
 * ─────────────────────────────────────────────────────────────────────────────
 * FOOTPRINT — the figures the site is allowed to print about itself
 * ─────────────────────────────────────────────────────────────────────────────
 * Every number here is COUNTED from the data that already decides it, never
 * typed. The homepage, the About page and the Figures band all read from this
 * file, so a line added to the card or a territory redrawn updates the copy by
 * itself and no page can quietly go stale.
 *
 * There is one figure the site prints that is NOT here, and cannot be: the
 * fifty years. Nothing in this repository knows when the company was founded,
 * and the client's own site publishes no founding year — only "five decades"
 * on the About page and "50 years of relationships" in the footer. It is
 * therefore written out in the copy that uses it, as their claim rather than
 * our calculation. If they ever give us a year, derive it here instead and the
 * number stops ageing on its own.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { manufacturers } from '../config/images';
import countyMap from './territory-counties.json';

/** 16 today, Xactform included — it is a real partner with no logo to show. */
export const manufacturerCount: number = manufacturers.length;

/**
 * The states the territory footprint touches: AL, FL, GA, MS, NC, SC, TN, VA.
 *
 * Taken from the first two digits of each county FIPS code, which is the state
 * code. The county map is the authority on where the company works, so the
 * state list is counted off it rather than written down a second time.
 */
export const stateCount: number = new Set(
  Object.keys(countyMap.counties).map((fips) => fips.padStart(5, '0').slice(0, 2)),
).size;

/**
 * Counties in the footprint. Not printed anywhere today, and deliberately so:
 * the map it comes from was read off a low-resolution image of the client's
 * legacy map, and a handful of Mississippi counties on the boundary are still
 * unconfirmed. The state count is robust to those — Mississippi is in the
 * footprint either way — but a precise county total is not, and publishing one
 * would be claiming more precision than the source supports.
 */
export const countyCount: number = Object.keys(countyMap.counties).length;
