/**
 * ─────────────────────────────────────────────────────────────────────────────
 * PRODUCT CATEGORIES — the eight, named once
 * ─────────────────────────────────────────────────────────────────────────────
 * Two pages need to agree about these: /products draws a card per category,
 * and /manufacturers tags each manufacturer with the categories it supplies
 * and links to the matching card.
 *
 * Before this file they agreed by coincidence. A tag reading "Cutting Tool &
 * Accessories" — the singular the live site uses on one of its two spellings
 * — would have linked to an anchor that does not exist, and nothing would
 * have complained: it would just have scrolled nowhere. Naming the eight in
 * one place and typing them makes that a build error instead.
 *
 * The slug is derived, never typed, for the same reason.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const PRODUCT_CATEGORIES = [
  'Cutting Tools & Accessories',
  'Fluids, Filtration & Air',
  'Hand & Power Tools',
  'Machinery & Accessories',
  'Marking Products',
  'Material Storage & Roller Tables',
  'Precision Tools & Metrology',
  'Gloves, Rags, Safety, Washroom, & Wipers',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

/**
 * "Cutting Tools & Accessories" -> "cutting-tools-accessories", which is also
 * what the live WordPress site calls that page. Used as the id on the card on
 * /products and as the anchor the manufacturer tags link to.
 */
export function categorySlug(category: ProductCategory): string {
  return category
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
