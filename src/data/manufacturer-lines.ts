/**
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT EACH MANUFACTURER ACTUALLY MAKES
 * ─────────────────────────────────────────────────────────────────────────────
 * Before this file, nothing anywhere on the site said what any of the
 * manufacturers made. /manufacturers was a wall of logos and names. A buyer
 * who needed bandsaw blades had no way to learn that is Amada, and
 * "Hangsterfer's" meant nothing unless you already knew it was coolant.
 *
 * Fourteen of them as of December 2026. The count is never written down
 * anywhere; everything that needs it counts the list.
 *
 * WHY IT COULD NOT BE LIFTED FROM THE CLIENT'S OWN SITE
 * The live WordPress site does have this mapping. Its product category pages
 * link to /manufacturers/m1/, /p1/, /p2/, /s1/ and /a1/, which look like
 * per-category brand lists. Every one of them sits behind a WishList Member
 * login wall, and so does /manufacturers/ itself. There is nothing to read.
 *
 * WHERE THESE SENTENCES COME FROM THEN
 * Each manufacturer's OWN public website, read page by page, and written down
 * in plain words. Not from memory, not from directories, and not from what a
 * brand name sounds like it ought to mean. Two exceptions, flagged inline
 * below, where the manufacturer's own site could not be read.
 *
 * They say what the company makes. They do not say it is excellent. Every
 * site read offered superlatives — "highest caliber product in the world",
 * "world's largest band saw manufacturer" — and none of them are repeated
 * here. A rep agency claiming its principals are the best is worth nothing;
 * saying precisely what they make is worth a great deal.
 *
 * STILL WORTH A PASS FROM THE CLIENT
 * These are their principals and they know them far better than any website
 * does. In particular a manufacturer may well supply something to Pittman's
 * territory that its own homepage does not lead with. Treat the mapping as a
 * good first draft, not as the line card.
 *
 * KEYED BY the `name` in src/config/images.ts, exactly. A name that does not
 * match is caught at build time by the lookup in manufacturers.astro rather
 * than silently rendering an empty tile.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ProductCategory } from './product-categories';

export interface ManufacturerLine {
  /** One sentence, plain, for someone who has never heard of them. */
  makes: string;
  /** Which of the eight categories on /products this one supplies. */
  categories: ProductCategory[];
  /**
   * Set where the claim is NOT from the manufacturer's own website. Rendered
   * nowhere; it exists so the next person knows which lines are weaker.
   */
  sourceNote?: string;
}

export const manufacturerLines: Record<string, ManufacturerLine> = {
  'Amada Machinery America': {
    makes:
      'Band saw machines and the blades for them, plus surface and profile grinders. This is Amada’s machinery arm — not the punch and laser side of the company.',
    categories: ['Machinery & Accessories', 'Cutting Tools & Accessories'],
    sourceNote:
      'amadamachinery.com serves a self-signed TLS certificate and cannot be fetched. ' +
      'Written from IMTS exhibitor listings and trade press instead, which agree on saws ' +
      'and grinding. The distinction from Amada America (punch presses, lasers) is real ' +
      'and worth keeping right. Confirm with the client.',
  },

  Eriez: {
    makes:
      'Magnetic separation, metal detection and material handling equipment — including the lift magnets on the machinery line.',
    categories: ['Machinery & Accessories'],
  },

  Graymills: {
    makes:
      'Parts washers, industrial pumps and coolant handling, together with the cleaning fluids and filters that go through them.',
    categories: ['Machinery & Accessories', 'Fluids, Filtration & Air'],
  },

  'Hangsterfer’s': {
    makes:
      'Metalworking fluids and nothing else: coolant concentrates, cutting oils, EDM dielectric fluid, metalforming compounds and machine lubricants.',
    categories: ['Fluids, Filtration & Air'],
  },

  Hospeco: {
    makes:
      'Gloves, wipers, safety supplies and washroom stock — most of the consumable half of the line card, from a company that both converts and distributes.',
    categories: ['Gloves, Rags, Safety, Washroom, & Wipers'],
  },

  Hufschmied: {
    makes:
      'German milling cutters and drills cut for the material rather than the machine — plastics, composites, graphite, aluminum and steel each get their own geometry.',
    categories: ['Cutting Tools & Accessories'],
  },

  'KYOCERA SGS Precision Tools': {
    makes:
      'Solid carbide end mills, drills, routers and micro tools, with their own coatings and a regrind service.',
    categories: ['Cutting Tools & Accessories'],
  },

  'Lexington Cutter Inc': {
    makes:
      'Carbide-tipped and solid carbide drills, reamers, end mills and counterbores, made in Florida, with custom tools cut to print.',
    categories: ['Cutting Tools & Accessories'],
  },

  'Markal (LACO)': {
    makes:
      'Industrial marking that survives the shop: solid paint sticks, liquid paint markers and temperature indicators, for surfaces that will not hold ink.',
    categories: ['Marking Products'],
    sourceNote:
      'From LA-CO/Markal trade listings and catalog descriptions rather than a single ' +
      'fetched page. The Paintstik and the valve-action markers are well documented; ' +
      'the temperature-indicator line is Tempil, a sister brand under LA-CO.',
  },

  'Mate Precision Technologies': {
    makes:
      'Tooling for sheet metal work — punch press and press brake tooling, workholding, and optics and nozzles for CO2 and fiber lasers.',
    categories: ['Machinery & Accessories'],
  },

  'Precision Twist (Dormer)': {
    makes:
      'Rotary cutting tools for North America: jobber, taper shank, aircraft extension and extra-length drills. Now one of the specialist brands under Dormer Pramet.',
    categories: ['Cutting Tools & Accessories'],
  },

  'Rego-Fix': {
    makes:
      'Swiss toolholding — the ER collet, which they introduced in 1972, plus powRgrip press-fit holders, clamping nuts and the measuring kit that goes with them.',
    categories: ['Cutting Tools & Accessories'],
  },

  Rocklin: {
    makes:
      'Dot peen and laser marking units, portable laser cleaners, and the Rocklinizer, which lays carbide onto steel to make it last longer.',
    categories: ['Marking Products', 'Machinery & Accessories'],
  },

  Starrett: {
    makes:
      'Two halves, both of them theirs: precision measuring tools, gages and granite surface plates, and band saw, hole saw and reciprocating blades.',
    categories: ['Precision Tools & Metrology', 'Cutting Tools & Accessories'],
  },

  /*
    Vargus and Xactform were here and were removed in December 2026 at the
    client's request. Both were threading specialists — Vargus threading and
    grooving tooling, Xactform Swiss solid carbide threading tools — so
    threading left the line card with them. The About page's product examples
    used to name a threading insert and no longer do.
  */
};
