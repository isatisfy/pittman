import { test, expect, type Page } from '@playwright/test';

/**
 * Guards the nav highlight across client-side navigation, and the About
 * dropdown.
 *
 * The header is transition:persist, so Astro keeps the existing header
 * element and discards the one the incoming page rendered. That makes the
 * server-rendered highlight correct only on a full page load — from then on,
 * the header's own script is the only thing that can move it.
 *
 * This caught a real bug: the script held the header in a closure taken at
 * startup, so once that element had been swapped out it was writing to a
 * detached node, and the highlight stuck on whichever page was opened first.
 * None of that is visible to a test that loads each page directly, which is
 * why every assertion below navigates by CLICKING.
 */

/** Only the top row. The About submenu lives inside this nav too. */
const TOP_NAV = 'header nav[aria-label="Primary navigation"] > ul > li > a';
const SUBMENU = 'header nav[aria-label="Primary navigation"] .submenu a';

/**
 * About points at one of its own children, so "go to About" and "is About
 * highlighted" are not the same path. Everything is addressed by href here
 * rather than by link text, because "About" is a substring of "About Pittman
 * Industrial" and a text match would hit whichever came first.
 */
const NAV = {
  Home: '/',
  About: '/about/pittman-industrial-marketing',
  Products: '/products',
  Services: '/services',
  Manufacturers: '/manufacturers',
  Blog: '/blog',
  Contact: '/contact',
} as const;

type Label = keyof typeof NAV;
const INNER: Label[] = ['About', 'Products', 'Services', 'Manufacturers', 'Blog', 'Contact'];

/** The top-level nav links currently styled and announced as the current page. */
async function highlighted(page: Page) {
  return page.evaluate((sel) => {
    const links = [...document.querySelectorAll(sel)];
    return {
      path: window.location.pathname,
      styled: links
        .filter((a) => a.classList.contains('bg-primary/10'))
        .map((a) => a.textContent?.trim().split('\n')[0].trim()),
      announced: links
        .filter((a) => a.hasAttribute('aria-current'))
        .map((a) => a.textContent?.trim().split('\n')[0].trim()),
    };
  }, TOP_NAV);
}

/**
 * Exactly one top-level link is marked, it is the expected one, and the
 * styling and the aria-current agree. Checking both matters: they are set in
 * the same pass, so a divergence means something is only half updating.
 */
async function expectOnly(page: Page, label: Label) {
  const state = await highlighted(page);
  expect(state.styled, `styled at ${state.path}`).toEqual([label]);
  expect(state.announced, `aria-current at ${state.path}`).toEqual([label]);
}

async function clickNav(page: Page, label: Label) {
  await page.click(`${TOP_NAV}[href="${NAV[label]}"]`);
  await page.waitForURL((url) => url.pathname === NAV[label]);
  await page.waitForTimeout(400); // let the view transition settle
}

test.describe('Primary navigation', () => {
  test('highlight follows the page when navigating from the homepage', async ({ page }) => {
    await page.goto('/');
    await expectOnly(page, 'Home');

    for (const label of INNER) {
      await clickNav(page, label);
      await expectOnly(page, label);
    }
  });

  test('the reported case: home, then About, then Services', async ({ page }) => {
    // Kept as its own test because it is the shortest sequence that fails.
    // Both hops matter. The first replaces the header element, which strands
    // any reference the script took at startup; the second then persists that
    // replacement, so a stale reference never points at the live header again.
    await page.goto('/');
    await clickNav(page, 'About');
    await expectOnly(page, 'About');

    await clickNav(page, 'Services');
    await expectOnly(page, 'Services');
  });

  test('highlight follows the page between inner pages', async ({ page }) => {
    // NOTE: entering by direct load does NOT reproduce the original bug - the
    // header the script captured is still the live one, so syncing it works.
    await page.goto('/about/pittman-industrial-marketing');
    await expectOnly(page, 'About');

    await clickNav(page, 'Services');
    await expectOnly(page, 'Services');

    await clickNav(page, 'Manufacturers');
    await expectOnly(page, 'Manufacturers');

    await clickNav(page, 'About');
    await expectOnly(page, 'About');
  });

  test('About stays highlighted on every page beneath it', async ({ page }) => {
    // About links to one of its own children, so the highlight depends on the
    // data-match prefix rather than on the href. Both the server pass and the
    // script have to agree about that, which is why this clicks in rather than
    // loading each page directly.
    await page.goto('/');
    await clickNav(page, 'About');
    await expectOnly(page, 'About');

    await page.click('header .submenu a[href="/about/our-team"]');
    await page.waitForURL((url) => url.pathname === '/about/our-team');
    await page.waitForTimeout(400);
    await expectOnly(page, 'About');

    await page.click('a[href="/about/our-team/tom-ferone"] >> nth=0');
    await page.waitForURL((url) => url.pathname === '/about/our-team/tom-ferone');
    await page.waitForTimeout(400);
    await expectOnly(page, 'About');
  });

  test('highlight follows browser back and forward', async ({ page }) => {
    await page.goto('/');
    await clickNav(page, 'About');
    await clickNav(page, 'Services');
    await expectOnly(page, 'Services');

    await page.goBack();
    await page.waitForTimeout(400);
    await expectOnly(page, 'About');

    await page.goForward();
    await page.waitForTimeout(400);
    await expectOnly(page, 'Services');
  });

  test('the header really is persisted across navigation', async ({ page }) => {
    // If this fails the highlight tests above may pass for the wrong reason:
    // a header that is replaced each time gets its highlight from the server.
    await page.goto('/about/pittman-industrial-marketing');
    await page.evaluate(() => {
      document.querySelector('header')?.setAttribute('data-persist-probe', 'original');
    });

    await clickNav(page, 'Services');

    const survived = await page.evaluate(
      () => document.querySelector('header')?.getAttribute('data-persist-probe'),
    );
    expect(survived, 'the header element should survive the swap').toBe('original');
  });
});

test.describe('About dropdown', () => {
  test('opens on hover and on keyboard focus', async ({ page }) => {
    await page.goto('/');
    const submenu = page.locator('header .submenu').first();
    await expect(submenu).toBeHidden();

    await page.hover(`${TOP_NAV}[href="${NAV.About}"]`);
    await expect(submenu).toBeVisible();

    // Focus is the part that matters: the panel is display:none until then,
    // so without :focus-within its links could never be tabbed to at all.
    await page.mouse.move(0, 400);
    await expect(submenu).toBeHidden();
    await page.focus(`${TOP_NAV}[href="${NAV.About}"]`);
    await expect(submenu).toBeVisible();
  });

  test('holds both sub-pages and they are reachable by keyboard', async ({ page }) => {
    await page.goto('/');
    await page.focus(`${TOP_NAV}[href="${NAV.About}"]`);

    const links = page.locator(SUBMENU);
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toHaveAttribute('href', '/about/pittman-industrial-marketing');
    await expect(links.nth(1)).toHaveAttribute('href', '/about/our-team');

    // Tab from the parent should land inside the panel, not skip past it.
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('href'));
    expect(focused).toBe('/about/pittman-industrial-marketing');
  });

  test('Escape dismisses it, as WCAG 1.4.13 requires', async ({ page }) => {
    await page.goto('/');
    const submenu = page.locator('header .submenu').first();

    await page.focus(`${TOP_NAV}[href="${NAV.About}"]`);
    await expect(submenu).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(submenu).toBeHidden();
  });

  test('the submenu marks the current sub-page', async ({ page }) => {
    await page.goto('/about/our-team');
    await page.focus(`${TOP_NAV}[href="${NAV.About}"]`);

    const current = page.locator(`${SUBMENU}[aria-current="page"]`);
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', '/about/our-team');
  });
});

test.describe('Mobile navigation', () => {
  const DRAWER_TOP = '#mobile-menu nav > ul > li > a';

  test('the drawer closes on navigation and updates its own highlight', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/about/pittman-industrial-marketing');

    const drawer = page.locator('#mobile-menu');
    const toggle = page.locator('#menu-toggle');

    await expect(drawer).toBeHidden();

    await toggle.click();
    await expect(drawer).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(`${DRAWER_TOP}[href="${NAV.About}"]`)).toHaveClass(/bg-primary\/10/);

    await page.locator(`${DRAWER_TOP}[href="${NAV.Services}"]`).click();
    await page.waitForTimeout(500);

    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(`${DRAWER_TOP}[href="${NAV.Services}"]`)).toHaveClass(
      /bg-primary\/10/,
    );
    await expect(page.locator(`${DRAWER_TOP}[href="${NAV.About}"]`)).not.toHaveClass(
      /bg-primary\/10/,
    );
  });

  test('the About sub-pages are listed outright, not behind another tap', async ({ page }) => {
    // There is nothing to hover on a phone, so the drawer shows the children
    // inline. If they ever go behind a disclosure, this should fail loudly.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await page.locator('#menu-toggle').click();

    const subLinks = page.locator('#mobile-menu nav ul ul a');
    await expect(subLinks).toHaveCount(2);
    await expect(subLinks.nth(0)).toBeVisible();
    await expect(subLinks.nth(1)).toBeVisible();
    await expect(subLinks.nth(1)).toHaveAttribute('href', '/about/our-team');
  });

  test('the drawer toggle is bound once, not once per navigation', async ({ page }) => {
    // The header persists, so re-running the setup could stack a second click
    // handler on the same button and make the drawer flip twice per tap.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/about/pittman-industrial-marketing');

    await page.locator('#menu-toggle').click();
    await expect(page.locator('#mobile-menu')).toBeVisible();
    await page.locator(`${DRAWER_TOP}[href="${NAV.Manufacturers}"]`).click();
    await page.waitForTimeout(500);

    await page.locator('#menu-toggle').click();
    await expect(page.locator('#mobile-menu')).toBeVisible();
    await page.locator('#menu-toggle').click();
    await expect(page.locator('#mobile-menu')).toBeHidden();
  });
});
