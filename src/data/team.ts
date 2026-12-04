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
   * Their introduction, shown on their own page — ONE STRING PER PARAGRAPH.
   *
   * These are the client's own words, carried over from the site this replaces
   * (one page per person under /about/<name>) and kept verbatim rather than
   * tightened: they are how these people describe themselves, and a bio is not
   * ours to rewrite. The only changes are typographic — a missing full stop,
   * and straight quotes to match the rest of the source.
   *
   * An array because several of them are genuinely multi-paragraph; a single
   * string silently flattened the long ones into a wall of text.
   */
  bio?: string[];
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
    bio: [
      'John joined the business following graduation from Mississippi State ' +
        'University. Over the past three decades he has performed territory ' +
        'management, sales management, operations, financial and IT oversight.',
      'International business experience includes 7 years of European ' +
        'cooperation selling complete machining solutions produced in Italy to ' +
        'wheel and hub manufacturers in the US, Canada and Mexico. He has ' +
        'participated in EMO, both Hanover and Paris. Global trade also brought ' +
        'opportunities in Asia where John visits and has exhibited Pittman ' +
        'Industrial Marketing in three specific Asian countries Taiwan, China ' +
        'and Japan.',
      'International business experiences have brought a global perspective to ' +
        'Pittman Industrial Marketing. The varied cultural experiences have been ' +
        'a catalyst in the development of many of the strategies Pittman ' +
        'implements. Knowing the culture of the buyer and the culture of the ' +
        'seller is key in relationships, and relationships are our strength.',
    ],
  },
  {
    slug: 'jeremy-roberts',
    name: 'Jeremy Roberts',
    role: 'Vice President, Territory Manager',
    groups: ['leadership', 'territory'],
    phone: '205-913-2967',
    page: true,
    portrait: jeremyRoberts,
    bio: [
      'Jeremy Roberts is our Alabama, Southern Mississippi, and the Panhandle ' +
        'of Florida Territory Manager. He has been with Pittman since July of ' +
        '2012. His role is to manage the territory in technical sales, both at ' +
        'the customer level, as well as the distribution level. In addition to ' +
        'territory management he is also factory trained in Bandsawing and ' +
        'provides Bandsaw service as well as Preventative Maintenance.',
      'Jeremy is active in the Industrial Supply Association as a member in the ' +
        '"Emerging Leaders" group of ISA. He is a Certified Professional ' +
        'Manufacturers Representative (CPMR), which is a certification earned ' +
        'after a 3 year course on executive training and professionalism and is ' +
        'given by the Institute for Professional Advancement. Jeremy completed ' +
        'his training at the University of Texas at Austin.',
      'In 2010 Jeremy graduated of Reinhardt University with a bachelor\u2019s ' +
        'degree in Sports Medicine. While attending Reinhardt, he was a Captain ' +
        'of the Reinhardt University Baseball team. In 2018 he was the recipient ' +
        'of the Reinhardt, "10 under 10 award", in recognition of achievements ' +
        'as a recent alumni.',
      'Jeremy lives in Trussville, AL with his wife Anna and two daughters.',
    ],
  },
  {
    slug: 'amanda-hudson',
    name: 'Amanda Hudson',
    role: 'Office Manager, Inside Sales',
    groups: ['inside'],
    phone: '205-224-9066',
    page: true,
    portrait: amandaHudson,
    bio: [
      'Amanda is our office manager and started here in September 2015. She ' +
        'graduated from the University of Alabama at Birmingham in April 2015 ' +
        'receiving a bachelor\u2019s degree in Healthcare Management. Amanda ' +
        'works closely with our territory managers, product specialists, and ' +
        'production staff. She is a multitasker, proficient at Excel and ' +
        'produces results with keen attention to detail. Amanda also manages ' +
        'our order processing, sales reporting software, and marketing platform ' +
        'while interacting with distribution and users daily. Amanda resides in ' +
        'Hoover, AL with her husband and two dogs.',
    ],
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
    bio: [
      'Liz has been with Pittman since 2007. Her responsibilities cover finance ' +
        'and company HR. Liz enjoys exercising, spending time with family and ' +
        'friends. She is married, has 3 grown daughters and 2 grandchildren. ' +
        'Liz graduated from Vanderbilt University with a BA degree.',
    ],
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
    bio: [
      // The old page ends mid-air, with no full stop. Added.
      'Anna has been with Pittman since 2014. She has a bachelor\u2019s degree ' +
        'in Business and Finance from Oglethorpe University in Atlanta, GA. She ' +
        'is married with two children.',
    ],
  },
  {
    slug: 'tom-ferone',
    name: 'Tom Ferone',
    role: 'Territory Manager',
    groups: ['territory'],
    phone: '919-274-3508',
    page: true,
    portrait: tomFerone,
    bio: [
      'Tom Ferone covers Virginia, North Carolina and Upstate South Carolina ' +
        'for us. He joined the Pittman team in December of 2018. He was born in ' +
        'New York just north of the Bronx, but grew up and resides in Raleigh, ' +
        'NC. Tom has been in the industrial tool sales profession for 13 years, ' +
        'has a degree as a machinist and background in tool repair. He has 2 ' +
        'great kids. Tom loves working with his hands and has been woodworking ' +
        'over 35 years. In recent years he has branched out into stained glass, ' +
        'and small welding/fab projects.',
    ],
  },
  {
    slug: 'kj-sinclair',
    name: 'KJ Sinclair',
    role: 'Territory Manager',
    groups: ['territory'],
    phone: '770-316-9790',
    page: true,
    portrait: kjSinclair,
    bio: [
      'KJ Sinclair serves as our territory manager for Georgia and the ' +
        'Lowcountry region of South Carolina. Born and raised in Metro Atlanta, ' +
        'KJ now resides in Sandy Springs with his wife Becky, their daughter ' +
        'Juniper, and two affectionate pitbulls. With eight years of overall ' +
        'sales experience, KJ brings a background in industrial distribution ' +
        'and air filtration. His expertise lies in delivering tailored ' +
        'solutions that meet the unique needs of our customers. Outside of work ' +
        'KJ enjoys spending time in nature, staying active at the ' +
        'gym/pool/yoga studio, as well as attending local concert venues.',
    ],
  },
  {
    slug: 'dave-thompson',
    name: 'Dave Thompson',
    role: 'Territory Manager',
    groups: ['territory'],
    phone: '205-789-9407',
    page: true,
    portrait: daveThompson,
    bio: [
      'David Thompson is our Territory Manager for the Florida peninsula. Dave ' +
        'is originally from the Midwest but now resides with his family in ' +
        'central Florida. Dave has 17+ years of industrial sales and account ' +
        'management experience with a background in machining and welding. Dave ' +
        'lives in Bartow, Florida with his wife of 18 years and their three ' +
        'boys, Braedan, Lincoln and Landon. Dave is an avid outdoorsman and ' +
        'enjoys every opportunity to get out and enjoy nature with his family.',
    ],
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
