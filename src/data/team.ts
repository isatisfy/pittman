/**
 * ─────────────────────────────────────────────────────────────────────────────
 * TEAM
 * ─────────────────────────────────────────────────────────────────────────────
 * The people. Who covers which territory is NOT here — see territories.ts.
 * Keeping the two apart is deliberate: territories outlast the people in them,
 * and reassigning one should not mean editing a person's record.
 *
 * EMAIL ADDRESSES ARE NOT IN THIS FILE, ON PURPOSE.
 * This repository is on GitHub, and the whole point of a contact form is that
 * staff addresses are not published. The contact handler resolves a slug to an
 * address from Vercel environment variables at request time — see api/contact.js.
 * Adding an `email` field here would undo that.
 *
 * ADDING SOMEONE
 *   1. Add an entry below. `slug` is the URL segment and the key everything
 *      else joins on, so it has to be unique and stable.
 *   2. If they get their own contact page, give them `page: true` and set the
 *      matching CONTACT_TO_<SLUG> variable in Vercel (see api/contact.js for
 *      the exact name it looks for).
 *   3. Drop a portrait in src/assets/images/team/ and import it below.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ImageMetadata } from 'astro';

import johnPittman from '../assets/images/team/john-pittman.png';
import jeremyRoberts from '../assets/images/team/jeremy-roberts.png';
import amandaHudson from '../assets/images/team/amanda-hudson.png';
import lizPittman from '../assets/images/team/liz-pittman.png';
import annaRoberts from '../assets/images/team/anna-roberts.jpg';
import tomFerone from '../assets/images/team/tom-ferone.png';
import kjSinclair from '../assets/images/team/kj-sinclair.png';
import daveThompson from '../assets/images/team/dave-thompson.jpg';

/** Headings the team page groups people under, in display order. */
export const groupOrder = ['leadership', 'inside', 'territory'] as const;
export type TeamGroup = (typeof groupOrder)[number];

export const groupLabels: Record<TeamGroup, string> = {
  leadership: 'Leadership',
  inside: 'Inside Support',
  territory: 'Territory Managers',
};

export interface TeamMember {
  /** URL segment, and the key territories.ts and api/contact.js join on. */
  slug: string;
  name: string;
  /** Job title as it should read on the page. */
  role: string;
  /**
   * Every heading this person belongs under. Jeremy Roberts is both Vice
   * President and a territory manager, and the client asked for one page, so
   * he is listed twice and linked once.
   */
  groups: TeamGroup[];
  /** Direct line, where there is one. Everyone else uses the main number. */
  phone?: string;
  /** Whether this person has their own page with a contact form. */
  page: boolean;
  portrait?: ImageMetadata;
  /**
   * A short introduction, shown on their own page.
   *
   * Carried over from the site this replaces, which had one for some people
   * and not others — so the page reads fine without it rather than leaving a
   * gap where a paragraph should be.
   */
  bio?: string;
}

export const team: TeamMember[] = [
  {
    slug: 'john-pittman',
    name: 'John Pittman',
    role: 'President',
    groups: ['leadership'],
    phone: '205-238-7743',
    page: true,
    portrait: johnPittman,
    bio:
      'International business experience has brought a global perspective to ' +
      'Pittman Industrial Marketing. Those varied cultural experiences have been ' +
      'a catalyst in the development of many of the strategies Pittman ' +
      'implements. Knowing the culture of the buyer and the culture of the ' +
      'seller is key in relationships, and relationships are our strength.',
  },
  {
    slug: 'jeremy-roberts',
    name: 'Jeremy Roberts',
    role: 'Vice President, Territory Manager',
    groups: ['leadership', 'territory'],
    phone: '205-913-2967',
    page: true,
    portrait: jeremyRoberts,
  },
  {
    slug: 'amanda-hudson',
    name: 'Amanda Hudson',
    role: 'Office Manager, Inside Sales',
    groups: ['inside'],
    phone: '205-224-9066',
    page: true,
    portrait: amandaHudson,
  },
  {
    slug: 'liz-pittman',
    name: 'Liz Pittman',
    role: 'Finance',
    groups: ['inside'],
    // See the note on Anna Roberts below: the old site crosses these two over.
    phone: '205-259-5291',
    page: true,
    portrait: lizPittman,
    bio:
      'Liz has been with Pittman since 2007. Her responsibilities cover finance ' +
      'and company HR. She graduated from Vanderbilt University with a BA, is ' +
      'married with three grown daughters and two grandchildren, and enjoys ' +
      'exercising and spending time with family and friends.',
  },
  {
    slug: 'anna-roberts',
    name: 'Anna Roberts',
    role: 'Finance',
    groups: ['inside'],
    /**
     * WORTH CONFIRMING WITH THE CLIENT.
     * The site this replaces disagrees with itself here. Anna's page shows
     * "Direct: 205-259-5261" but the link underneath it dials 205-259-5291,
     * which is the number Liz's page gives as hers; Liz's page then lists
     * 205-259-5261 as an "Office" number, which is not the main office line.
     * It reads like a page copied from one to the other with the link left
     * behind. The printed numbers are taken as correct, since those are what
     * anyone reading the old site would have used.
     */
    phone: '205-259-5261',
    page: true,
    portrait: annaRoberts,
  },
  {
    slug: 'tom-ferone',
    name: 'Tom Ferone',
    role: 'Territory Manager',
    groups: ['territory'],
    phone: '919-274-3508',
    page: true,
    portrait: tomFerone,
  },
  {
    slug: 'kj-sinclair',
    name: 'KJ Sinclair',
    role: 'Territory Manager',
    groups: ['territory'],
    phone: '770-316-9790',
    page: true,
    portrait: kjSinclair,
  },
  {
    slug: 'dave-thompson',
    name: 'Dave Thompson',
    role: 'Territory Manager',
    groups: ['territory'],
    phone: '205-789-9407',
    page: true,
    portrait: daveThompson,
  },
];

const bySlug = new Map(team.map((m) => [m.slug, m]));

/** Throws on an unknown slug: a dead link should fail the build, not ship. */
export function member(slug: string): TeamMember {
  const m = bySlug.get(slug);
  if (!m) {
    throw new Error(
      `No team member with slug "${slug}". Known slugs: ${team.map((t) => t.slug).join(', ')}`,
    );
  }
  return m;
}

export const membersIn = (group: TeamGroup): TeamMember[] =>
  team.filter((m) => m.groups.includes(group));

/** Everyone who gets their own page — the set [slug].astro generates. */
export const membersWithPages = (): TeamMember[] => team.filter((m) => m.page);

/** Digits only, for tel: links. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** (205) 913-2967 from 205-913-2967. */
export const formatPhone = (phone: string) => {
  const d = phone.replace(/\D/g, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : phone;
};
