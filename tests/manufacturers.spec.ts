import { test, expect } from '@playwright/test';
import { manufacturerLines } from '../src/data/manufacturer-lines';
import { PRODUCT_CATEGORIES, categorySlug } from '../src/data/product-categories';

/**
 * /manufacturers and the one thing it exists to do: say what each partner
 * makes, and point at the matching card on /products.
 *
 * WHAT THE BUILD ALREADY CATCHES, SO THESE TESTS DO NOT
 * A logo with no sentence throws in manufacturers.astro. A tag naming a
 * category that does not exist is a TypeScript error, because the eight are a
 * union type in src/data/product-categories.ts.
 *
 * WHAT IT DOES NOT CATCH, WHICH IS WHY THIS FILE EXISTS
 * Nothing guarantees /products actually RENDERS a card for every one of the
 * eight. Its `categories` array is hand-written; drop an entry and every tag
 * pointing at it links to an anchor that is simply not there. The browser
 * does not complain, the build does not complain, the link just scrolls
 * nowhere. That is the failure worth a test.
 *
 * The names come from manufacturer-lines.ts rather than from the logo list in
 * src/config/images.ts, which cannot be imported here: it imports .png files,
 * and Node has no loader for those outside Vite. The build's throw already
 * guarantees the two lists agree, so reading either one is reading both.
 */

/** The partners, keyed exactly as the logo list keys them. */
const names = Object.keys(manufacturerLines);

test.describe('Manufacturers page', () => {
  test('every manufacturer says what it makes, and no more are listed', async ({ page }) => {
    await page.goto('/manufacturers');

    /*
      Counted, not asserted against a number. The line card is the client's to
      change — Vargus and Xactform came off it in December 2026 — and a test
      that has to be edited every time one does is a test people learn to
      edit without reading.

      What it is worth pinning is that the two lists agree. The build throws
      on a logo with no sentence; this catches the other direction, a sentence
      left behind for a manufacturer whose logo is gone, which would otherwise
      sit in the data file unnoticed.
    */
    const rendered = await page
      .locator('section ul[role="list"] > li')
      .filter({ has: page.locator('h3') })
      .count();
    expect(rendered, 'the page and manufacturer-lines.ts disagree on who is listed').toBe(
      names.length,
    );

    for (const name of names) {
      const heading = page.getByRole('heading', { name, exact: true, level: 3 });
      await expect(heading, `no heading on the page for ${name}`).toBeVisible();

      // The sentence sits next to its heading, not merely somewhere on the
      // page — otherwise the descriptions could all belong to the wrong logos.
      const card = page.locator('li').filter({ has: heading }).last();
      await expect(card).toContainText(manufacturerLines[name].makes.slice(0, 40));
    }
  });

  test('every category tag lands on a card that exists on /products', async ({ page }) => {
    await page.goto('/manufacturers');

    const hrefs = await page.locator('a[href^="/products#"]').evaluateAll((links) =>
      links.map((a) => (a as HTMLAnchorElement).getAttribute('href') as string),
    );

    // Sanity: the tags are actually rendered. A page with none would pass the
    // loop below while telling a buyer nothing.
    expect(hrefs.length).toBeGreaterThan(names.length);

    const wanted = [...new Set(hrefs.map((href) => href.split('#')[1]))];

    await page.goto('/products');
    for (const slug of wanted) {
      await expect(
        page.locator(`#${slug}`),
        `/manufacturers links to /products#${slug}, which no card on /products has`,
      ).toBeVisible();
    }
  });

  test('/products has a card for all eight categories, named and anchored', async ({ page }) => {
    await page.goto('/products');

    for (const category of PRODUCT_CATEGORIES) {
      const card = page.locator(`#${categorySlug(category)}`);
      await expect(card, `no card on /products for "${category}"`).toBeVisible();
      await expect(card.getByRole('heading', { level: 3 })).toHaveText(category);
    }
  });

  test('the logos stay unlinked, and are not announced twice', async ({ page }) => {
    await page.goto('/manufacturers');

    /*
      The client asked for logos that do not link anywhere. The category tags
      added beside them are the only links in the grid, and they all point at
      /products — so a link to anything else here is a regression.
      Breadcrumbs and the CTA sit outside this list.
     */
    const links = page.locator('section ul[role="list"] a');
    const targets = await links.evaluateAll((all) =>
      all.map((a) => (a as HTMLAnchorElement).getAttribute('href') as string),
    );
    expect(targets.every((href) => href.startsWith('/products#'))).toBe(true);

    // Each name is printed as a heading, so the logo beside it is decorative.
    const captioned = await page
      .locator('section ul[role="list"] img[alt]:not([alt=""])')
      .count();
    expect(captioned, 'a logo gained alt text that repeats the name beside it').toBe(0);
  });
});
