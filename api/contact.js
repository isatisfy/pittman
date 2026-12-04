/**
 * ─────────────────────────────────────────────────────────────────────────────
 * CONTACT FORM HANDLER  (Vercel serverless function)
 * ─────────────────────────────────────────────────────────────────────────────
 * Replaces Netlify Forms, which this site used until it moved to Vercel.
 *
 * WHY THIS EXISTS
 * Netlify intercepted the form POST at its edge and stored the submission with
 * no code at all. Vercel has no equivalent, so a form left as-is would POST to
 * a static HTML file and the message would vanish with no error anyone would
 * notice. This handler is that missing piece.
 *
 * WHAT IT DOES
 * Takes the urlencoded POST from /contact, checks the honeypot, validates the
 * fields, emails the message on, and redirects the browser to a normal page.
 * No JavaScript is needed in the browser for any of it — the form is a plain
 * HTML POST and this replies with a redirect, so it works with JS disabled.
 *
 * SETUP — IT WILL NOT SEND UNTIL THESE ARE SET IN VERCEL
 * (Project → Settings → Environment Variables)
 *
 *   RESEND_API_KEY      required. From https://resend.com → API Keys.
 *   CONTACT_FROM_EMAIL  required. Must be at a domain verified in Resend,
 *                       e.g. website@pittmanindustrial.com. It is the envelope
 *                       sender, NOT the person who filled in the form.
 *   CONTACT_TO_EMAIL    optional. Defaults to the address below.
 *
 *   CONTACT_TO_<SLUG>   one per team member who has their own contact page,
 *                       with the slug upper-cased and hyphens as underscores:
 *                         CONTACT_TO_JOHN_PITTMAN
 *                         CONTACT_TO_JEREMY_ROBERTS
 *                         CONTACT_TO_AMANDA_HUDSON
 *                         CONTACT_TO_LIZ_PITTMAN
 *                         CONTACT_TO_ANNA_ROBERTS
 *                         CONTACT_TO_TOM_FERONE
 *                         CONTACT_TO_KJ_SINCLAIR
 *                         CONTACT_TO_DAVE_THOMPSON
 *                       Add one when a territory is reassigned to someone new.
 *
 * HOW THE RECIPIENT IS CHOSEN
 * The form posts a team member's SLUG, never an address, and the only thing
 * this does with it is look up an environment variable whose name it builds
 * from a strictly sanitised version of it. So the set of addresses that can
 * ever be reached is exactly the set configured in Vercel: a tampered slug
 * cannot send mail anywhere of the sender's choosing.
 *
 * The WordPress site this replaces chose the recipient from a ?salesman= query
 * parameter echoed into the form unvalidated, and five map regions passed five
 * differently-spelled values with nothing checking them. An unrecognised slug
 * here goes to the main inbox WITH a line saying who it was meant for, because
 * a misrouted lead someone can forward beats a lost one.
 *
 * Missing configuration is treated as a FAILURE, never as a quiet success.
 * That is the whole lesson of the Netlify Forms trap this replaces: a contact
 * form that looks like it worked is worse than one that visibly did not.
 *
 * SWAPPING PROVIDERS
 * Resend is used through its plain REST API, so there is no dependency to
 * install and nothing here is Resend-shaped except sendEmail() below. Point
 * that one function at Postmark, SendGrid or SMTP and the rest is unchanged.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Where messages go when CONTACT_TO_EMAIL is not set. Keep in step with src/data/client.ts. */
const DEFAULT_TO = 'info@pittmanindustrial.com';

/** Page shown after a successful send. A real page in src/pages, not generated here. */
const SUCCESS_PATH = '/contact/success';

/**
 * Where to send someone back to when we cannot tell which form they used —
 * the body was unreadable, say. Normal failures go back to the page the form
 * was actually on, which it posts as `return_to`.
 */
const DEFAULT_RETURN_PATH = '/contact/';

/** Back to the form. The ?error is read by a small script beside the form. */
const ERROR_PATH = `${DEFAULT_RETURN_PATH}?error=send`;

/** Refuse absurd payloads before doing any work. A real message is a few KB. */
const MAX_BODY_BYTES = 64 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).send('Method Not Allowed');
  }

  let fields;
  try {
    fields = new URLSearchParams(await readBody(req));
  } catch (err) {
    console.error('[contact] could not read the request body:', err);
    return redirect(res, ERROR_PATH);
  }

  const name = (fields.get('name') || '').trim();
  const email = (fields.get('email') || '').trim();
  const phone = (fields.get('phone') || '').trim();
  const company = (fields.get('company') || '').trim();
  const message = (fields.get('message') || '').trim();
  const honeypot = (fields.get('bot-field') || '').trim();

  // Where to send the visitor back to if this fails, so a manager's page
  // returns to that page rather than dumping them on the general form.
  const errorPath = `${safeReturnPath(fields.get('return_to'))}?error=send`;

  // Spam bots fill in every field they find, including the hidden one. Send
  // them to the success page: telling them they were caught only teaches them
  // to stop filling it in. This mirrors what Netlify did.
  if (honeypot) {
    console.warn('[contact] honeypot filled, submission dropped');
    return redirect(res, SUCCESS_PATH);
  }

  // The browser enforces `required` too, but a POST can arrive from anywhere.
  if (!name || !email || !message || !looksLikeEmail(email)) {
    console.warn('[contact] rejected: missing or malformed fields');
    return redirect(res, errorPath);
  }

  const { to, intendedFor } = resolveRecipient(fields.get('to'));
  const from = process.env.CONTACT_FROM_EMAIL;
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey || !from) {
    // Loud on purpose. This is the state the site is in the moment it deploys
    // with no environment variables set, and it must not look like success.
    console.error(
      '[contact] NOT SENT - missing configuration. ' +
        `RESEND_API_KEY ${apiKey ? 'present' : 'MISSING'}, ` +
        `CONTACT_FROM_EMAIL ${from ? 'present' : 'MISSING'}. ` +
        'Set both in Vercel then redeploy.',
    );
    return redirect(res, errorPath);
  }

  try {
    await sendEmail({ apiKey, from, to, name, email, phone, company, message, intendedFor });
  } catch (err) {
    console.error('[contact] send failed:', err);
    return redirect(res, errorPath);
  }

  return redirect(res, SUCCESS_PATH);
}

/**
 * Turn the posted slug into a real address.
 *
 * The slug never reaches an address directly: it is sanitised to the shape a
 * slug is allowed to have, turned into an environment variable NAME, and that
 * variable is read. Anything unrecognised falls through to the main inbox,
 * carrying a note of who it was meant for so the office can forward it.
 */
function resolveRecipient(rawSlug) {
  const fallback = process.env.CONTACT_TO_EMAIL || DEFAULT_TO;
  const slug = typeof rawSlug === 'string' ? rawSlug.trim().toLowerCase() : '';

  if (!slug) return { to: fallback, intendedFor: null };

  // Strict: lowercase letters, digits and hyphens, and short. This is what
  // stops the slug being used to go fishing through the environment.
  if (!/^[a-z][a-z0-9-]{0,40}$/.test(slug)) {
    console.warn('[contact] ignoring malformed "to" value, using the main inbox');
    return { to: fallback, intendedFor: null };
  }

  const address = process.env[`CONTACT_TO_${slug.toUpperCase().replace(/-/g, '_')}`];
  if (!address) {
    console.warn(
      `[contact] no CONTACT_TO_${slug.toUpperCase().replace(/-/g, '_')} is set — ` +
        `sending to ${fallback} and noting it was meant for "${slug}".`,
    );
    return { to: fallback, intendedFor: slug };
  }

  return { to: address, intendedFor: null };
}

/**
 * Only ever an absolute path on this site.
 *
 * The form supplies this, so without the check it would be an open redirect:
 * a crafted POST could bounce someone to another site carrying this site's
 * name in the referrer. Anything that is not a plain "/..." path — including
 * "//evil.example" and "https://…" — is discarded for the contact page.
 */
function safeReturnPath(value) {
  if (typeof value !== 'string') return DEFAULT_RETURN_PATH;
  const path = value.trim();
  if (!path.startsWith('/') || path.startsWith('//')) return DEFAULT_RETURN_PATH;
  if (/[\x00-\x1f\s]/.test(path)) return DEFAULT_RETURN_PATH;
  // Strip any query or fragment: this function's job is to supply the path,
  // and ?error=send is appended by the caller.
  return path.split(/[?#]/)[0] || DEFAULT_RETURN_PATH;
}

/**
 * Hand the message to Resend.
 *
 * reply_to is the point of this: it is set to whoever filled in the form, so
 * hitting reply in the inbox answers the customer rather than the website.
 */
async function sendEmail({ apiKey, from, to, name, email, phone, company, message, intendedFor }) {
  // Only set when the slug did not resolve to a configured address. It is the
  // difference between a lead the office can forward and one nobody knows was
  // meant for someone else.
  const misrouted = intendedFor
    ? `NOTE: this was sent from the page for "${intendedFor}", but no address ` +
      `is configured for them, so it came here instead. Please forward it.`
    : null;

  const lines = [
    misrouted,
    misrouted ? '' : null,
    `Name:    ${name}`,
    `Email:   ${email}`,
    phone ? `Phone:   ${phone}` : null,
    company ? `Company: ${company}` : null,
    '',
    message,
  ].filter((line) => line !== null);

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      reply_to: email,
      subject: intendedFor
        ? `Website enquiry from ${name} (for ${intendedFor})`
        : `Website enquiry from ${name}`,
      text: lines.join('\n'),
      html:
        (misrouted
          ? `<p style="padding:10px;background:#fdf1d6;border:1px solid #e0a81e">${escapeHtml(misrouted)}</p>`
          : '') +
        '<table cellpadding="0" cellspacing="0"><tbody>' +
        row('Name', name) +
        row('Email', email) +
        (phone ? row('Phone', phone) : '') +
        (company ? row('Company', company) : '') +
        '</tbody></table>' +
        `<hr><div style="white-space:pre-wrap">${escapeHtml(message)}</div>`,
    }),
  });

  if (!response.ok) {
    // Resend puts the reason in the body; without it the log says only "400".
    const detail = await response.text().catch(() => '<no body>');
    throw new Error(`Resend responded ${response.status}: ${detail}`);
  }
}

function row(label, value) {
  return (
    `<tr><td style="padding:2px 12px 2px 0"><strong>${escapeHtml(label)}</strong></td>` +
    `<td style="padding:2px 0">${escapeHtml(value)}</td></tr>`
  );
}

/**
 * Everything here comes from a stranger on the internet and is about to be put
 * into an HTML email, so it is escaped. The plain-text part needs no escaping.
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Deliberately loose. Address syntax is far stranger than most patterns allow,
 * and the only authority on whether an address works is trying to send to it.
 * This exists to catch "", "hello" and other obvious rubbish, nothing more.
 */
function looksLikeEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

/** Read the raw request body, refusing anything oversized. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error(`body exceeded ${MAX_BODY_BYTES} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * 303 See Other, not 302: it tells the browser to follow up with a GET. That
 * is what turns the POST into a normal page view, so a refresh on the success
 * page does not offer to submit the form again.
 */
function redirect(res, location) {
  res.setHeader('Location', location);
  return res.status(303).end();
}
