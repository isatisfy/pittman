/**
 * ─────────────────────────────────────────────────────────────────────────────
 * FOOTPRINT — the figures the site is allowed to print about itself
 * ─────────────────────────────────────────────────────────────────────────────
 * Every number here is COUNTED from the data that already decides it, never
 * typed. The homepage, the About page and the Figures band all read from this
 * file, so a line added to the card or a territory redrawn updates the copy by
 * itself and no page can quietly go stale.
 *
 * The years in business used to be the exception — written out as "fifty"
 * because no founding year was published anywhere. The client has since given
 * it: 1973. It is now derived like everything else, so the copy ages by itself
 * and nobody has to remember to change "fifty" to "sixty" in 2033.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { manufacturers } from '../config/images';
import countyMap from './territory-counties.json';

/**
 * The year Jack Pittman founded the company. Given by the client; it is not
 * published on the live site, so this file is the only record of it and the
 * About page is the only place it appears in words. Do not "tidy" it away.
 */
export const foundedYear = 1973;

/**
 * Years in business, counted at BUILD TIME.
 *
 * Two things follow from that, both deliberate:
 *
 * 1. This is a static site, so the number is baked into the HTML when the site
 *    is built. It does not tick over on its own in a browser — it changes on
 *    the next deploy after New Year. Any site that redeploys even occasionally
 *    will be right; one left untouched for two years will read low, which is
 *    the safe direction to be wrong in.
 *
 * 2. It increments on 1 January, not on the founding anniversary, because the
 *    client gave a year and not a date. If they founded in December 1973 then
 *    for most of the anniversary year this is one higher than the strictly
 *    true figure. That is the ordinary convention for "in business since
 *    1973", and the alternative is asking them what day it was.
 */
export const yearsInBusiness: number = new Date().getFullYear() - foundedYear;

/**
 * The same number spelled out, for prose — "fifty-three" reads better than
 * "53" in the middle of a sentence, and a heading that opens with a numeral
 * looks like a statistic rather than a sentence.
 *
 * Good to 99, which outlasts everyone involved.
 */
const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];
const TENS = [
  '', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
];

function spell(n: number): string {
  if (n < 20) return ONES[n] ?? String(n);
  if (n > 99) return String(n);
  const tens = TENS[Math.floor(n / 10)];
  const ones = n % 10;
  return ones ? `${tens}-${ONES[ones]}` : tens;
}

/** "fifty-three" — for mid-sentence use. */
export const yearsInWords: string = spell(yearsInBusiness);

/** "Fifty-three" — for the start of a sentence or a heading. */
export const YearsInWords: string =
  yearsInWords.charAt(0).toUpperCase() + yearsInWords.slice(1);

/**
 * 14 today. Counted off the line card rather than typed, so removing a
 * manufacturer updates the About page's lead and meta description and the
 * figures band on the homepage at the same time as the logo wall — which is
 * exactly what happened when Vargus and Xactform came off in December 2026.
 */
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
