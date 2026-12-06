import { test, expect } from '@playwright/test';
import { Readable } from 'node:stream';
import handler from '../api/contact.js';

/**
 * The service request path, which replaces "Service Request (#7)" on the live
 * WordPress site — the only route a customer has for reporting a broken
 * machine, and the thing the rebuild had dropped.
 *
 * Two halves. The page is checked in a browser like everything else. The
 * handler is called directly, because nothing a browser can do reaches it:
 * api/contact.js only runs on Vercel, `npm run preview` serves static files
 * and will 404 the POST, and the email body is the part that actually matters
 * — a form that submits beautifully and sends an email with no serial number
 * in it has failed at the only job it has.
 */

/** The eleven the live form offers, with its "Preventive Maintence" fixed. */
const ISSUES = [
  'Blade guides',
  'Cut quality',
  'Electrical',
  'Feed',
  'Mechanical',
  'Out of square cut',
  'Parts',
  'Preventive maintenance',
  'Shuttle',
  'Tilt',
  'Vise',
];

test.describe('Service request page', () => {
  test('the form posts to the handler and declares what it is', async ({ page }) => {
    await page.goto('/services/request');

    const form = page.locator('form[name="service-request"]');
    await expect(form).toHaveAttribute('action', '/api/contact');
    await expect(form).toHaveAttribute('method', /post/i);

    // `to` is a slug, never an address — the handler resolves it to
    // CONTACT_TO_SERVICE. `form` is what makes it a repair rather than an
    // enquiry; without it the machine fields are silently ignored.
    await expect(form.locator('input[name="to"]')).toHaveValue('service');
    await expect(form.locator('input[name="form"]')).toHaveValue('service');
    await expect(form.locator('input[name="return_to"]')).toHaveValue('/services/request');

    // No address inside the form. This is the whole point of posting a slug:
    // the recipient is resolved from an environment variable at request time.
    // (Scoped to the form — the footer prints the general address on purpose.)
    const markup = await form.evaluate((el) => el.outerHTML);
    expect(markup).not.toContain('@pittmanindustrial.com');
  });

  test('every symptom from the live form is offered, and spelled properly', async ({ page }) => {
    await page.goto('/services/request');

    const boxes = page.locator('input[name="issues"]');
    await expect(boxes).toHaveCount(ISSUES.length);

    const values = await boxes.evaluateAll((els) =>
      els.map((el) => (el as HTMLInputElement).value),
    );
    expect(values).toEqual(ISSUES);

    // The live form misspells this one. Guard against someone "restoring" it.
    expect(values).toContain('Preventive maintenance');
    expect(values).not.toContain('Preventive Maintence');
  });

  test('the machine fields are there, because they are the point of the form', async ({ page }) => {
    await page.goto('/services/request');

    for (const name of ['machine_brand', 'machine_model', 'machine_serial']) {
      await expect(page.locator(`input[name="${name}"]`)).toHaveCount(1);
    }
    for (const name of ['site_address', 'site_city', 'site_state', 'site_zip']) {
      await expect(page.locator(`input[name="${name}"]`)).toHaveCount(1);
    }
  });

  test('the handler’s required fields are the ones marked required', async ({ page }) => {
    await page.goto('/services/request');

    // api/contact.js rejects a submission missing any of these, so the form
    // must not let one leave the browser without them.
    for (const selector of ['input[name="name"]', 'input[name="email"]', 'textarea[name="message"]']) {
      await expect(page.locator(selector)).toHaveAttribute('required', '');
    }
  });

  test('the honeypot is present and hidden from everyone', async ({ page }) => {
    await page.goto('/services/request');

    const honeypot = page.locator('input[name="bot-field"]');
    await expect(honeypot).toHaveCount(1);
    await expect(honeypot).toBeHidden();
  });

  test('the services page leads here, and the page leads back to contact', async ({ page }) => {
    await page.goto('/services');
    await expect(page.locator('a[href="/services/request"]').first()).toBeVisible();

    await page.goto('/services/request');
    await expect(
      page.locator('main a[href="/contact"], section a[href="/contact"]').first(),
    ).toBeVisible();
  });
});

/**
 * Calls api/contact.js the way Vercel would, with the network stubbed.
 *
 * Returns the JSON body that would have gone to Resend, or null when nothing
 * was sent — which is itself the assertion for the honeypot and the
 * missing-configuration cases.
 */
async function post(body: Record<string, string | string[]>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(body)) {
    if (Array.isArray(value)) value.forEach((v) => params.append(key, v));
    else params.append(key, value);
  }

  const req = Readable.from([Buffer.from(params.toString(), 'utf8')]) as any;
  req.method = 'POST';

  const res: any = { headers: {} as Record<string, string> };
  res.setHeader = (k: string, v: string) => { res.headers[k] = v; };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.end = () => res;
  res.send = () => res;

  const realFetch = globalThis.fetch;
  const realKey = process.env.RESEND_API_KEY;
  const realFrom = process.env.CONTACT_FROM_EMAIL;
  let sent: any = null;

  process.env.RESEND_API_KEY = 'test-key-not-a-real-one';
  process.env.CONTACT_FROM_EMAIL = 'website@example.test';
  globalThis.fetch = (async (_url: string, init: any) => {
    sent = JSON.parse(init.body);
    return { ok: true, status: 200, text: async () => '' };
  }) as any;

  try {
    await handler(req, res);
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = realKey;
    if (realFrom === undefined) delete process.env.CONTACT_FROM_EMAIL;
    else process.env.CONTACT_FROM_EMAIL = realFrom;
  }

  return { sent, location: res.headers.Location as string | undefined };
}

const BASE = { name: 'Dale Cooper', email: 'dale@example.test', message: 'It stopped.' };

test.describe('Service request handler', () => {
  test('the machine details reach the email, above the free text', async () => {
    const { sent, location } = await post({
      ...BASE,
      form: 'service',
      to: 'service',
      company: 'Twin Peaks Fabrication',
      machine_brand: 'Amada',
      machine_model: 'HA-250',
      machine_serial: 'SN-90210',
      issues: ['Out of square cut', 'Blade guides'],
      site_address: '12 Mill Road',
      site_city: 'Birmingham',
      site_state: 'AL',
      site_zip: '35211',
      message: 'Drifting about 2mm over 100mm since Tuesday.',
    });

    expect(location).toBe('/contact/success');
    expect(sent).not.toBeNull();

    expect(sent.subject).toContain('Service request');
    expect(sent.subject).toContain('Dale Cooper');

    for (const fragment of ['Amada', 'HA-250', 'SN-90210', 'Out of square cut', 'Blade guides']) {
      expect(sent.text, `plain text should carry "${fragment}"`).toContain(fragment);
      expect(sent.html, `html should carry "${fragment}"`).toContain(fragment);
    }

    // The site address is assembled from four fields into one readable line.
    expect(sent.text).toContain('12 Mill Road, Birmingham, AL, 35211');

    // Machine before message: on a phone the top of the mail is all you get.
    expect(sent.text.indexOf('SN-90210')).toBeLessThan(sent.text.indexOf('Drifting about'));

    // Replying answers the customer, not the website.
    expect(sent.reply_to).toBe('dale@example.test');
  });

  test('a service request with blank machine fields still says it is one', async () => {
    const { sent } = await post({ ...BASE, form: 'service', to: 'service' });

    expect(sent.subject).toContain('Service request');
    expect(sent.text).toContain('-- MACHINE --');
    expect(sent.text).toContain('(not given)');
    expect(sent.text).toContain('(none ticked)');
  });

  test('an ordinary contact message gets no machine block', async () => {
    const { sent } = await post({ ...BASE, company: 'Great Northern' });

    expect(sent.subject).toContain('Website enquiry');
    expect(sent.subject).not.toContain('Service request');
    expect(sent.text).not.toContain('-- MACHINE --');
    expect(sent.text).not.toContain('(not given)');
  });

  test('machine fields sent without the marker are ignored, not half-handled', async () => {
    // Guards the explicit `form=service` gate. Without it, an ordinary message
    // that happened to carry a stray field would come out as a repair job.
    const { sent } = await post({ ...BASE, machine_serial: 'SN-90210' });

    expect(sent.subject).toContain('Website enquiry');
    expect(sent.text).not.toContain('SN-90210');
  });

  test('a flood of ticked boxes is capped rather than passed through', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `Symptom ${i}`);
    const { sent } = await post({ ...BASE, form: 'service', issues: many });

    const listed = sent.text.split('\n').find((l: string) => l.startsWith('Issues:')) ?? '';
    expect(listed.split(',').length).toBeLessThanOrEqual(20);
    expect(sent.text).not.toContain('Symptom 59');
  });

  test('an unrecognised slug still sends, and says who it was meant for', async () => {
    // CONTACT_TO_SERVICE is not set in this process, which is exactly the
    // state the site deploys in. A misrouted repair beats a lost one.
    const { sent, location } = await post({ ...BASE, form: 'service', to: 'service' });

    expect(location).toBe('/contact/success');
    expect(sent.subject).toContain('(for service)');
    expect(sent.text.toLowerCase()).toContain('forward');
  });

  test('the honeypot drops a service request without sending', async () => {
    const { sent, location } = await post({
      ...BASE,
      form: 'service',
      'bot-field': 'I am a robot',
      machine_serial: 'SN-90210',
    });

    expect(sent).toBeNull();
    // Told it succeeded on purpose: saying "caught you" teaches bots to stop
    // filling the field in.
    expect(location).toBe('/contact/success');
  });

  test('a service request missing required fields goes back to its own page', async () => {
    const { sent, location } = await post({
      name: 'Dale Cooper',
      email: 'not-an-email',
      message: 'It stopped.',
      form: 'service',
      return_to: '/services/request',
    });

    expect(sent).toBeNull();
    expect(location).toBe('/services/request?error=send');
  });
});
