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

/**
 * The cities, and what they prove.
 *
 * These assertions are the real guard on the map's geometry. The territory
 * shapes are generated from Census county boundaries, and the question that
 * actually matters to the business is not "is the outline right" but "does my
 * city reach the right person". Every expectation below was read off the map
 * this replaces, by sampling the colour under each of its fifteen city markers.
 *
 * COLUMBIA IS WHY THIS EXISTS.
 * The first version of the map cut South Carolina along the 34th parallel.
 * Columbia sits at 34.0007°N — seven ten-thousandths of a degree north of the
 * line — so the state capital silently went to the wrong territory. Nothing
 * failed; the map just looked plausible and sent those enquiries to the wrong
 * manager. A shape test would not have caught it. This does.
 */
const CITY_TERRITORY: Record<string, string> = {
  Richmond: 'va-nc-nsc',
  Raleigh: 'va-nc-nsc',
  Charlotte: 'va-nc-nsc',
  Nashville: 'tn-nms',
  Memphis: 'tn-nms',
  Columbia: 'ga-ssc',
  Atlanta: 'ga-ssc',
  Birmingham: 'al-sms-nwfl',
  Montgomery: 'al-sms-nwfl',
  Jackson: 'al-sms-nwfl',
  Mobile: 'al-sms-nwfl',
  Tallahassee: 'al-sms-nwfl',
  Jacksonville: 'fl-pr',
  Tampa: 'fl-pr',
  Miami: 'fl-pr',
};

/** Which region's fill each city marker actually falls inside, per the browser. */
async function citiesByRegion(page: Page) {
  return page.evaluate(() => {
    const out: Record<string, string[]> = {};
    for (const marker of document.querySelectorAll<SVGElement>('[data-city]')) {
      const name = marker.dataset.city!;
      const point = new DOMPoint(Number(marker.dataset.x), Number(marker.dataset.y));
      out[name] = [];
      for (const region of document.querySelectorAll('svg a.region')) {
        for (const p of region.querySelectorAll<SVGGeometryElement>('path')) {
          if (p.isPointInFill(point)) out[name].push(region.getAttribute('data-t') || '');
        }
      }
    }
    return out;
  });
}

test.describe('Cities on the map', () => {
  test('all fifteen are drawn, with Birmingham as the head office', async ({ page }) => {
    await page.goto(TEAM);
    const markers = page.locator('[data-city]');
    await expect(markers).toHaveCount(15);

    // The star is the one thing on the map that is not a territory, so it
    // should stay exactly one thing.
    await expect(page.locator('[data-hq="true"]')).toHaveCount(1);
    await expect(page.locator('[data-city="Birmingham"][data-hq="true"]')).toHaveCount(1);

    const names = await page.evaluate(() =>
      [...document.querySelectorAll('.city-label')].map((t) => t.textContent?.trim()),
    );
    expect(names).toContain('Columbia');
    expect(new Set(names).size, 'every city should be named once').toBe(15);
  });

  test('each city falls in the territory the old map put it in', async ({ page }) => {
    await page.goto(TEAM);
    const found = await citiesByRegion(page);

    for (const [city, expected] of Object.entries(CITY_TERRITORY)) {
      expect(found[city], `${city} should be on the map`).toBeTruthy();
      expect(
        found[city],
        `${city} should sit in ${expected}, and in exactly one territory`,
      ).toEqual([expected]);
    }
  });

  test('a city name never swallows the click meant for its territory', async ({ page }) => {
    // The names are drawn over the fills and several of them cross a border.
    // If they took pointer events, clicking "Columbia" would do nothing while
    // clicking an inch away would reach a manager.
    await page.goto(TEAM);
    const blocking = await page.evaluate(() =>
      [...document.querySelectorAll('.cities, .city-mark, .city-label')].filter(
        (el) => getComputedStyle(el).pointerEvents !== 'none',
      ).length,
    );
    expect(blocking, 'city markers and names must not take pointer events').toBe(0);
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
    //
    // The portrait above each name links to the same page, so the count has to
    // skip the aria-hidden ones. That is the whole point of hiding them: a
    // screen reader should hear Jeremy twice here, once per heading, not four
    // times.
    const links = await page.evaluate(
      () =>
        [...document.querySelectorAll('a[href="/about/our-team/jeremy-roberts"]')].filter(
          (a) =>
            !a.closest('svg') &&
            !a.classList.contains('legend-link') &&
            a.getAttribute('aria-hidden') !== 'true',
        ).length,
    );
    expect(links, 'Jeremy Roberts should appear under both headings').toBe(2);
  });

  test('a clickable portrait does not duplicate its name for screen readers', async ({ page }) => {
    // Faces are the obvious thing to click, so each portrait links to the same
    // page its name does. Two adjacent links to one destination is a well
    // known annoyance for anyone not using a mouse — it doubles the length of
    // the roster in a screen reader and in the tab order — so the portrait is
    // hidden from both and the name stays the one real link.
    await page.goto(TEAM);

    const portraits = page.locator('a.portrait-link');
    await expect(portraits.first()).toBeVisible();

    const bad = await page.evaluate(() =>
      [...document.querySelectorAll('a.portrait-link')]
        .filter(
          (a) => a.getAttribute('aria-hidden') !== 'true' || a.getAttribute('tabindex') !== '-1',
        )
        .map((a) => a.getAttribute('href')),
    );
    expect(bad, 'every portrait link must be aria-hidden and untabbable').toEqual([]);

    // And it must still go where the name goes.
    const mismatched = await page.evaluate(() =>
      [...document.querySelectorAll('li')]
        .filter((li) => li.querySelector('a.portrait-link'))
        .map((li) => ({
          portrait: li.querySelector('a.portrait-link')?.getAttribute('href'),
          name: li
            .querySelector('p.font-heading a[href^="/about/our-team/"]')
            ?.getAttribute('href'),
        }))
        .filter((p) => p.portrait !== p.name),
    );
    expect(mismatched, 'a portrait and its name must lead to the same person').toEqual([]);
  });

  test('clicking a portrait opens that person', async ({ page }) => {
    // aria-hidden and tabindex="-1" remove a link from assistive technology
    // and the tab order, but they must not stop a mouse click working — which
    // is the only reason the link is there.
    await page.goto(TEAM);
    const portrait = page.locator('a.portrait-link[href="/about/our-team/amanda-hudson"]');
    await expect(portrait).toHaveCount(1);

    await portrait.click();
    await page.waitForURL((url) => url.pathname === '/about/our-team/amanda-hudson');
    await expect(page.locator('h1')).toHaveText('Amanda Hudson');
  });

  test('every name on the roster links to that person, and the page exists', async ({
    page,
    request,
  }) => {
    // Was "everyone with a page is linked and everyone else is not", naming
    // the four people who had no page. They all have one now — the office
    // staff route enquiries the same way the territory managers do — so the
    // assertion that keeps its meaning is that each name reaches the page
    // belonging to that person, rather than any page at all. A card linking
    // to the wrong colleague is the failure worth catching, and a hardcoded
    // list of who does and does not have a page could not see it.
    await page.goto(TEAM);
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('li')]
        .filter((li) => li.querySelector('p.font-heading'))
        .map((li) => ({
          name: li.querySelector('p.font-heading')?.textContent?.trim() ?? '',
          href: li.querySelector('a[href^="/about/our-team/"]')?.getAttribute('href') ?? '',
        })),
    );

    expect(cards.length, 'the roster should list people').toBeGreaterThan(4);

    for (const card of cards) {
      expect(card.href, `${card.name} should link to their own page`).toMatch(
        /^\/about\/our-team\/[a-z0-9-]+$/,
      );
      const res = await request.get(card.href);
      expect(res.status(), `${card.name} -> ${card.href}`).toBe(200);
    }

    // And the link has to lead to the right person, not merely to someone.
    for (const card of [...new Map(cards.map((c) => [c.href, c])).values()]) {
      await page.goto(card.href);
      await expect(page.locator('h1'), `${card.href} should be ${card.name}`).toHaveText(card.name);
    }
  });

  test('everyone listed can be written to', async ({ page }) => {
    // The office staff were added to the roster long before they had anywhere
    // for a message to go. Each person's page has to carry a form addressed to
    // them by slug, or their card on the team page is a dead end.
    await page.goto(TEAM);
    const hrefs = await page.evaluate(() => [
      ...new Set(
        [...document.querySelectorAll('li a[href^="/about/our-team/"]')].map(
          (a) => a.getAttribute('href') ?? '',
        ),
      ),
    ]);
    expect(hrefs.length).toBeGreaterThan(4);

    for (const href of hrefs) {
      await page.goto(href);
      const slug = href.split('/').pop();
      const to = page.locator('form[name="contact"] input[name="to"]');
      await expect(to, `${href} should have a contact form`).toHaveCount(1);
      await expect(to, `${href} should post its own slug`).toHaveValue(slug!);
    }
  });
  test('everyone on the roster has their bio, and the long ones keep their paragraphs', async ({
    page,
  }) => {
    // The bios were missed in the first pass: six of the eight people were
    // migrated with a photo, a phone number and a form, and no introduction.
    // Nothing failed, the pages just read as stubs — which is exactly the kind
    // of omission a build cannot see, so it is asserted here instead.
    //
    // The paragraph count matters as much as the text. The bio field was a
    // single string to begin with, and Jeremy's four paragraphs and John's
    // three flattened into one unbroken block. Counting them catches a
    // regression to that shape, which still builds and still reads as prose.
    const EXPECTED: Record<string, { paragraphs: number; opens: string }> = {
      'john-pittman': { paragraphs: 3, opens: 'John joined the business' },
      'jeremy-roberts': { paragraphs: 4, opens: 'Jeremy Roberts is our Alabama' },
      'amanda-hudson': { paragraphs: 1, opens: 'Amanda is our office manager' },
      'liz-pittman': { paragraphs: 1, opens: 'Liz has been with Pittman since 2007' },
      'anna-roberts': { paragraphs: 1, opens: 'Anna has been with Pittman since 2014' },
      'tom-ferone': { paragraphs: 1, opens: 'Tom Ferone covers Virginia' },
      'kj-sinclair': { paragraphs: 1, opens: 'KJ Sinclair serves as our territory manager' },
      'dave-thompson': { paragraphs: 1, opens: 'David Thompson is our Territory Manager' },
    };

    // Everyone with a page has to appear in the table above, so adding someone
    // and forgetting their bio fails here rather than shipping a stub page.
    await page.goto(TEAM);
    const slugs = await page.evaluate(() => [
      ...new Set(
        [...document.querySelectorAll('li a[href^="/about/our-team/"]')].map(
          (a) => a.getAttribute('href')?.split('/').pop() ?? '',
        ),
      ),
    ]);
    expect(slugs.sort(), 'everyone on the roster needs a bio listed here').toEqual(
      Object.keys(EXPECTED).sort(),
    );

    for (const [slug, want] of Object.entries(EXPECTED)) {
      await page.goto(`${TEAM}/${slug}`);
      const paragraphs = page.locator('main div.space-y-5 > p');
      await expect(paragraphs, `${slug} bio paragraphs`).toHaveCount(want.paragraphs);
      await expect(paragraphs.first(), `${slug} bio opening`).toContainText(want.opens);

      // A paragraph rendered as "[object Object]" or left empty would still
      // pass a count, so each one has to carry real prose.
      for (const text of await paragraphs.allInnerTexts()) {
        expect(text.trim().length, `${slug} has an empty bio paragraph`).toBeGreaterThan(40);
      }
    }
  });
});
