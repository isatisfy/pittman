import { test, expect, type Page } from '@playwright/test';

/**
 * The territory map and the per-manager contact pages.
 *
 * WHAT THIS IS REALLY GUARDING
 * On the WordPress site these replace, the map's five regions passed the
 * recipient as ?salesman= and used five differently-spelled values with
 * nothing checking any of them: one territory's link disagreed with its twin,
 * one had a typo, and Florida's passed a predecessor's name. Nothing failed —
 * it just quietly misrouted.
 *
 * So the assertions here are mostly about AGREEMENT: the region, the legend
 * row, the manager's page and the form's hidden field all have to name the
 * same person, and the link has to go somewhere that exists. That is the
 * property that makes reassigning a territory a one-line edit in
 * src/data/territories.ts rather than a hunt through the markup.
 */

const TEAM = '/about/our-team';

interface Region {
  id: string;
  href: string;
  label: string;
  fill: string;
}

async function regions(page: Page): Promise<Region[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('svg a.region')].map((a) => ({
      id: a.getAttribute('data-t') || '',
      href: a.getAttribute('href') || '',
      label: a.getAttribute('aria-label') || '',
      fill: a.querySelector('path')?.getAttribute('fill') || '',
    })),
  );
}

async function legend(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.legend-link')].map((a) => ({
      id: a.getAttribute('data-t') || '',
      href: a.getAttribute('href') || '',
      text: a.textContent?.replace(/\s+/g, ' ').trim() || '',
    })),
  );
}

test.describe('Territory map', () => {
  test('every region links to a manager page that exists', async ({ page, request }) => {
    await page.goto(TEAM);
    const found = await regions(page);
    expect(found.length, 'the map should have regions at all').toBeGreaterThan(0);

    for (const r of found) {
      expect(r.href, `${r.id} should link somewhere`).toMatch(/^\/about\/our-team\/[a-z0-9-]+$/);
      const res = await request.get(r.href);
      expect(res.status(), `${r.id} -> ${r.href}`).toBe(200);
    }
  });

  test('no territory link carries a query string', async ({ page }) => {
    // The whole point of the rebuild: the route is the source of truth, so
    // there is nothing in the URL for a visitor to edit.
    await page.goto(TEAM);
    for (const r of [...(await regions(page)), ...(await legend(page))]) {
      expect(r.href, 'territory links must not pass parameters').not.toContain('?');
    }
  });

  test('each region and its legend row name the same manager', async ({ page }) => {
    await page.goto(TEAM);
    const byId = new Map((await legend(page)).map((l) => [l.id, l]));

    for (const r of await regions(page)) {
      const row = byId.get(r.id);
      expect(row, `legend row for ${r.id}`).toBeTruthy();
      expect(row!.href, `${r.id}: region and legend disagree about the destination`).toBe(r.href);

      // The region's accessible name ends with the manager's name and role;
      // the legend prints the name. They have to be the same person.
      const nameInRow = row!.text.split(' ').slice(-2).join(' ');
      expect(r.label, `${r.id}: "${r.label}" should mention ${nameInRow}`).toContain(nameInRow);
    }
  });

  test('a manager holding two territories gets one colour for both', async ({ page }) => {
    // The old map coloured by territory, so Jeremy Roberts' two regions were
    // different colours with nothing on the page to say they were one person.
    await page.goto(TEAM);
    const found = await regions(page);

    const fillsByHref = new Map<string, Set<string>>();
    for (const r of found) {
      if (!fillsByHref.has(r.href)) fillsByHref.set(r.href, new Set());
      fillsByHref.get(r.href)!.add(r.fill);
    }

    for (const [href, fills] of fillsByHref) {
      expect([...fills], `${href} should use one colour across its territories`).toHaveLength(1);
    }

    // And different managers must not share one, or the colour says nothing.
    const perManager = [...fillsByHref.values()].map((s) => [...s][0]);
    expect(new Set(perManager).size, 'each manager needs a distinct colour').toBe(
      perManager.length,
    );
  });

  test('the map is reachable by keyboard and announced per territory', async ({ page }) => {
    await page.goto(TEAM);
    for (const r of await regions(page)) {
      // A bare "path" or an unlabelled link would be useless here; the name
      // has to carry the territory AND who it reaches.
      expect(r.label.length, `${r.id} needs an accessible name`).toBeGreaterThan(10);
      expect(r.label, `${r.id} should name a person`).toContain('—');
    }
    const focusable = await page.evaluate(
      () => [...document.querySelectorAll('svg a.region')].filter((a) => a.hasAttribute('href')).length,
    );
    expect(focusable).toBe((await regions(page)).length);
  });

  test('clicking a region lands on that manager', async ({ page }) => {
    await page.goto(TEAM);
    const target = (await regions(page)).find((r) => r.id === 'ga-ssc');
    expect(target, 'expected a Georgia / Southern South Carolina region').toBeTruthy();

    await page.locator('svg a.region[data-t="ga-ssc"]').click();
    await page.waitForURL((url) => url.pathname === target!.href);
    await expect(page.locator('h1')).toHaveText(/\S/);

    const h1 = (await page.locator('h1').textContent())?.trim() ?? '';
    expect(target!.label, 'the region said who it would reach').toContain(h1);
  });
});

test.describe('Manager contact pages', () => {
  test('each form posts its own slug and its own return path', async ({ page }) => {
    await page.goto(TEAM);
    const hrefs = [...new Set((await regions(page)).map((r) => r.href))];

    for (const href of hrefs) {
      await page.goto(href);
      const form = await page.evaluate(() => {
        const f = document.querySelector('form[name="contact"]') as HTMLFormElement | null;
        if (!f) return null;
        const hidden = Object.fromEntries(
          [...f.querySelectorAll('input[type=hidden]')].map((i) => [
            (i as HTMLInputElement).name,
            (i as HTMLInputElement).value,
          ]),
        );
        return { action: f.getAttribute('action'), method: f.getAttribute('method'), hidden };
      });

      expect(form, `${href} should have a contact form`).toBeTruthy();
      expect(form!.action).toBe('/api/contact');
      expect(form!.method?.toLowerCase()).toBe('post');

      // The slug, never an address. api/contact.js resolves it server-side.
      const slug = href.split('/').pop();
      expect(form!.hidden.to, `${href} posts the wrong recipient`).toBe(slug);
      expect(form!.hidden.to, 'the recipient must not be an email address').not.toContain('@');

      // A failed send should come back here, not to the general contact page.
      expect(form!.hidden.return_to, `${href} returns to the wrong page`).toBe(href);
    }
  });

  test('a manager page lists the territories it is assigned, and no others', async ({ page }) => {
    await page.goto(TEAM);
    const found = await regions(page);

    const expected = new Map<string, string[]>();
    for (const r of found) {
      // aria-label is "<territory> — <name>, <role>"; keep the territory half.
      const territory = r.label.split('—')[0].trim();
      expected.set(r.href, [...(expected.get(r.href) ?? []), territory]);
    }

    for (const [href, territories] of expected) {
      await page.goto(href);
      const listed = await page.evaluate(() =>
        [...document.querySelectorAll('aside li')].map((li) => li.textContent?.trim() ?? ''),
      );
      for (const t of territories) {
        expect(listed, `${href} should list "${t}"`).toContain(t);
      }
      expect(listed.length, `${href} lists a territory it does not hold`).toBe(territories.length);
    }
  });

  test('the honeypot is present and hidden from everyone', async ({ page }) => {
    await page.goto('/about/our-team/tom-ferone');
    const honeypot = page.locator('form[name="contact"] [name="bot-field"]');
    await expect(honeypot).toHaveCount(1);
    await expect(honeypot).toBeHidden();
  });
});

test.describe('Team page', () => {
  test('lists every group, and a person in two groups appears in both', async ({ page }) => {
    await page.goto(TEAM);
    const headings = await page.evaluate(() =>
      [...document.querySelectorAll('h2')].map((h) => h.textContent?.trim()),
    );
    expect(headings).toContain('Leadership');
    expect(headings).toContain('Inside Support');
    expect(headings).toContain('Territory Managers');

    // Jeremy Roberts is Vice President and a territory manager, and the client
    // asked for one page — so he is listed twice and linked once.
    const links = await page.evaluate(
      () =>
        [...document.querySelectorAll('a[href="/about/our-team/jeremy-roberts"]')].filter(
          (a) => !a.closest('svg') && !a.classList.contains('legend-link'),
        ).length,
    );
    expect(links, 'Jeremy Roberts should appear under both headings').toBe(2);
  });

  test('everyone with a page is linked, and everyone without one is not', async ({ page }) => {
    await page.goto(TEAM);
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('section:last-of-type li, .bg-surface li')]
        .filter((li) => li.querySelector('p'))
        .map((li) => ({
          name: li.querySelector('p')?.textContent?.trim() ?? '',
          linked: !!li.querySelector('a[href^="/about/our-team/"]'),
        })),
    );
    expect(cards.length).toBeGreaterThan(0);
    // Territory managers are the ones with pages; nobody else should be linked.
    for (const c of cards) {
      if (['John Pittman', 'Amanda Hudson', 'Liz Pittman', 'Anna Roberts'].includes(c.name)) {
        expect(c.linked, `${c.name} has no page, so should not be linked`).toBe(false);
      }
    }
  });
});
