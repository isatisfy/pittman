import { test, expect, type Page } from '@playwright/test';

/**
 * Guards where you land vertically after a client-side navigation.
 *
 * THE BUG THIS CAUGHT
 * The footer was transition:persist. Astro saves document.activeElement across
 * a view transition only when it is inside a persisted element, and restores it
 * afterwards with a bare .focus() - no preventScroll. Clicking a footer link
 * focused it; the swap correctly reset scroll to the top; Astro then re-focused
 * that same still-live link, and the browser scrolled it back into view at the
 * end of the new document. So every footer link landed you at the bottom of the
 * page you had just asked for, gliding there because of the
 * html { scroll-behavior: smooth } in global.css.
 *
 * TWO THINGS MATTER FOR REPRODUCING IT
 *  1. The click must be a REAL click. A programmatic element.click() does not
 *     focus the link, so no active element is saved and nothing is restored -
 *     the whole thing looks fine. Playwright's .click() dispatches a real mouse
 *     event, so these tests see it.
 *  2. You must already be scrolled down. The footer is only in the viewport,
 *     and only reachable to click, at the bottom of the page.
 */

// Every page the footer links to. /about is not among them: it is a host-level
// redirect (see vercel.json), so it is not a page the build emits.
const PAGES = [
  '/about/pittman-industrial-marketing',
  '/about/our-team',
  '/products',
  '/services',
  '/manufacturers',
  '/blog',
  '/contact',
];

/** Where the page could be scrolled to at most. 0 means it does not scroll. */
async function metrics(page: Page) {
  return page.evaluate(() => ({
    y: Math.round(window.scrollY),
    max: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
    path: window.location.pathname,
  }));
}

async function scrollToBottom(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: 1e6, behavior: 'instant' }));
  await page.waitForTimeout(200);
}

/**
 * Wait until scrolling has actually stopped, rather than for a fixed number of
 * milliseconds.
 *
 * global.css sets html { scroll-behavior: smooth }, so a restored scroll
 * position is ANIMATED to, not jumped to. How long that animation takes is a
 * function of the distance, which is a function of how long the page is — so a
 * fixed wait is a bet on page length. That bet came due when the homepage grew
 * past 5000px: the restore was landing correctly at 4313, but a flat 900ms
 * sampled it mid-flight at ~4150 and the test failed perhaps one run in three,
 * only under parallel load. The page was never wrong; the stopwatch was.
 *
 * Polls for two consecutive equal readings, so it returns as soon as the
 * animation settles however long the page becomes.
 *
 * The grace period is not padding. A restore does not begin the instant the
 * navigation resolves, so sampling immediately can read 0 twice before the
 * animation starts and call that settled — which would make this helper
 * report "we are at the top" for a page that is about to scroll somewhere
 * else, and quietly turn the back-button test into one that always passes.
 * 300ms is comfortably more than the gap measured before the scroll begins.
 */
async function waitForScrollToSettle(page: Page, timeout = 5000) {
  const GRACE = 300;
  const INTERVAL = 100;

  await page.waitForTimeout(GRACE);

  const startedAt = Date.now();
  let previous = -1;

  while (Date.now() - startedAt < timeout) {
    const y = await page.evaluate(() => Math.round(window.scrollY));
    if (y === previous) return y;
    previous = y;
    await page.waitForTimeout(INTERVAL);
  }

  return previous;
}

/**
 * Landed at the top, and the page was actually long enough for "the top" to
 * mean something. Without that second check a short page would pass for free.
 */
async function expectAtTop(page: Page, expectedPath: string) {
  await waitForScrollToSettle(page);
  const m = await metrics(page);
  expect(m.path, 'navigated to the right page').toBe(expectedPath);
  expect(m.max, `${expectedPath} should be scrollable, or this proves nothing`).toBeGreaterThan(100);
  expect(m.y, `scroll position on ${expectedPath}`).toBeLessThanOrEqual(5);
}

test.describe('Scroll position after navigation', () => {
  test('every footer link lands at the top of its page', async ({ page }) => {
    await page.goto('/');

    for (const href of PAGES) {
      await scrollToBottom(page);
      const before = await metrics(page);
      expect(before.y, 'should be at the bottom before clicking').toBeGreaterThan(100);

      await page.locator(`footer a[href="${href}"]`).first().click();
      await expectAtTop(page, href);
    }
  });

  test('the footer brand link lands at the top of the homepage', async ({ page }) => {
    await page.goto('/about/pittman-industrial-marketing');
    await scrollToBottom(page);
    await page.locator('footer a[href="/"]').first().click();
    await expectAtTop(page, '/');
  });

  test('a header link from the bottom of the page lands at the top', async ({ page }) => {
    // The header is persisted and gets the same focus restore, but it is
    // sticky at the top so it never had the bug. Kept so that stays true.
    await page.goto('/about/pittman-industrial-marketing');
    await scrollToBottom(page);
    await page.click('header nav[aria-label="Primary navigation"] a[href="/services"]');
    await expectAtTop(page, '/services');
  });

  test('footer links land at the top on mobile too', async ({ page }) => {
    // Worth its own case: the footer stacks on mobile, so it is far taller and
    // the destination documents are much longer.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await scrollToBottom(page);
    await page.locator('footer a[href="/services"]').first().click();
    await expectAtTop(page, '/services');
  });

  test('footer links land at the top with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await scrollToBottom(page);
    await page.locator('footer a[href="/products"]').first().click();
    await expectAtTop(page, '/products');
  });

  test('browser back from the top returns to where you were', async ({ page }) => {
    // The flip side: resetting scroll on forward navigation must not break
    // history restoration, which is the one case that SHOULD restore a scroll.
    await page.goto('/');
    await scrollToBottom(page);
    const away = await metrics(page);

    await page.locator('footer a[href="/services"]').first().click();
    await expectAtTop(page, '/services');

    await page.goBack();
    await waitForScrollToSettle(page);
    const back = await metrics(page);
    expect(back.path).toBe('/');
    expect(back.y, 'should be near where we left the homepage').toBeGreaterThan(away.y - 100);
  });
});
