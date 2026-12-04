/**
 * ─────────────────────────────────────────────────────────────────────────────
 * TERRITORY ASSIGNMENTS
 * ─────────────────────────────────────────────────────────────────────────────
 * Who covers which territory. This is the ONLY place that answers that, and it
 * is meant to be edited by hand.
 *
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │ TO REASSIGN A TERRITORY: change one slug in ASSIGNMENTS below.            │
 * │                                                                           │
 * │ Everything follows from it — the map's links, the legend, the roster, the │
 * │ territory list on each manager's page, and which address the contact form │
 * │ routes to. Nothing else needs touching, and the map geometry never needs  │
 * │ regenerating: shapes and people are deliberately separate files.          │
 * │                                                                           │
 * │ The new manager needs: an entry in team.ts with `page: true`, a portrait, │
 * │ and a CONTACT_TO_<SLUG> environment variable in Vercel. The build fails   │
 * │ with a named error if the first is missing; api/contact.js refuses to     │
 * │ send, visibly, if the last is.                                            │
 * └───────────────────────────────────────────────────────────────────────────┘
 *
 * Territory shapes, names and ids come from territory-geometry.ts, which is
 * generated from Census boundary data — see scripts/generate-territory-map.mjs.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { territories as shapes, type TerritoryShape } from './territory-geometry';
import { member, membersWithPages as teamMembersWithPages, type TeamMember } from './team';

/**
 * Territory id → the slug of the manager who covers it, from team.ts.
 *
 * INTERIM: 'tn-nms' (Tennessee / Northern Mississippi) is covered by Jeremy
 * Roberts only until the company fills the post — expected January 2026. When
 * the new manager starts, add them to team.ts and change the one line below.
 * Nothing else about this territory changes: same shape, same id, same URL on
 * the map, same place in the legend.
 *
 * One manager can hold several territories — Jeremy currently holds two, and
 * they are drawn in the same colour because the map colours by manager, not by
 * territory. That is the one thing that will look different the day 'tn-nms'
 * is reassigned, and it is the point: it will stop matching Alabama's colour.
 */
export const ASSIGNMENTS: Record<string, string> = {
  'tn-nms': 'jeremy-roberts', // interim — see note above
  'al-sms-nwfl': 'jeremy-roberts',
  'va-nc-nsc': 'tom-ferone',
  'ga-ssc': 'kj-sinclair',
  'fl-pr': 'dave-thompson',
};

export interface Territory extends TerritoryShape {
  /** The manager covering it, resolved from ASSIGNMENTS. */
  manager: TeamMember;
  /** Their page. The map links here — there is no query parameter anywhere. */
  href: string;
}

/**
 * Shapes joined to people.
 *
 * Both halves are checked. A territory with no assignment, or an assignment
 * naming someone who is not in team.ts or has no page, throws here — which
 * means the build fails with the id in the message rather than shipping a
 * region that links nowhere. The old WordPress map had exactly that problem:
 * five regions passed five differently-spelled values and nothing checked them.
 */
export const territories: Territory[] = shapes.map((shape) => {
  const slug = ASSIGNMENTS[shape.id];
  if (!slug) {
    throw new Error(
      `Territory "${shape.id}" (${shape.name}) has no entry in ASSIGNMENTS in ` +
        `src/data/territories.ts. Every territory on the map needs a manager.`,
    );
  }
  const manager = member(slug); // throws, by name, if the slug is unknown
  if (!manager.page) {
    throw new Error(
      `Territory "${shape.id}" is assigned to ${manager.name}, who has no page ` +
        `(page: false in team.ts). The map region would link nowhere.`,
    );
  }
  return { ...shape, manager, href: `/about/our-team/${manager.slug}` };
});

/** Catches an ASSIGNMENTS key that no longer matches a territory on the map. */
const shapeIds = new Set(shapes.map((s) => s.id));
for (const id of Object.keys(ASSIGNMENTS)) {
  if (!shapeIds.has(id)) {
    throw new Error(
      `ASSIGNMENTS has "${id}", which is not a territory on the map. ` +
        `Known ids: ${[...shapeIds].join(', ')}`,
    );
  }
}

/** The territories one manager covers, in map order. */
export const territoriesFor = (slug: string): Territory[] =>
  territories.filter((t) => t.manager.slug === slug);

/**
 * Colour index per manager, so one person's regions share a colour wherever
 * they appear. The old map coloured by territory, so Jeremy's two regions were
 * different colours and nothing on the page said they were the same person.
 *
 * Taken from ROSTER ORDER, not map order, so that reassigning a territory
 * does not repaint the whole map. Keyed off the map, handing Tennessee to a
 * new manager shifted every other manager's colour along by one — a much
 * bigger-looking change than the one actually being made.
 *
 * ONLY PEOPLE WHO HOLD A TERRITORY ARE COUNTED. This was briefly keyed off
 * everyone with a page instead, which was fine while that meant the same four
 * people — and then the office staff got pages of their own, four names went
 * in ahead of the managers, and the map's palette ran out and wrapped: Dave
 * Thompson came out the same colour as Jeremy Roberts, which is precisely the
 * thing this index exists to prevent.
 *
 * ADD NEW PEOPLE AT THE END of the list in team.ts and everyone already there
 * keeps the colour they have. Inserting someone in the middle re-colours the
 * people below them, which is harmless but looks like more than it is.
 */
const holdsATerritory = new Set(territories.map((t) => t.manager.slug));

export const managerColorIndex: Record<string, number> = Object.fromEntries(
  teamMembersWithPages()
    .filter((m) => holdsATerritory.has(m.slug))
    .map((m, i) => [m.slug, i]),
);

/** How many distinct managers currently hold a territory. */
export const managerCount = new Set(territories.map((t) => t.manager.slug)).size;
