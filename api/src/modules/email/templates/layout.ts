/**
 * The shared email layout (SPEC-2026-12-email-notifications.md §3.4): table-based HTML with
 * inline CSS, which is what email clients render reliably, plus a plain-text alternative.
 * Plain template literals, no React. Every value from the database goes through `esc`.
 */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface EmailContext {
  /** Origins for buttons, without a trailing slash. */
  clientSiteUrl: string;
  adminSiteUrl: string;
  replyTo: string;
  /** The recipient's first name, or '' when unknown. */
  firstName: string;
}

export interface EmailBody {
  subject: string;
  /** Shown in the inbox list next to the subject. */
  preview: string;
  /** Paragraphs, already escaped; may contain <strong>. */
  paragraphs: string[];
  /** Label/value rows, e.g. amount due. Values are escaped here. */
  details?: [string, string][];
  button?: { label: string; url: string };
  /** Plain-text version of `paragraphs`, in order. */
  textParagraphs: string[];
}

const CENTRE = 'Skolopals Tutoring Centre';
const BRAND = '#24103a';
const ACCENT = '#f5c211';

export function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const money = new Intl.NumberFormat('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 123400 → "R1 234.00" (the same format the in-app messages use). */
export function rands(cents: unknown): string {
  // en-ZA groups with a non-breaking space and uses a comma for decimals; the portal uses a dot.
  return `R${money.format(Number(cents ?? 0) / 100).replace(/\s/g, ' ').replace(',', '.')}`;
}

/** "2026-12-12" → "Fri 12 Dec 2026". A date-only value, so read in UTC to avoid a day shift. */
export function longDate(isoDate: unknown): string {
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('weekday')} ${get('day')} ${get('month')} ${get('year')}`;
}

export function render(body: EmailBody, ctx: EmailContext): RenderedEmail {
  const greeting = ctx.firstName ? `Hi ${ctx.firstName},` : 'Hello,';
  const logoUrl = `${ctx.clientSiteUrl}/images/logo.png`;

  const details = body.details?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:8px 0 20px;border-collapse:collapse;background:#f6f7f9;border-radius:8px">
        ${body.details
          .map(
            ([label, value]) => `<tr>
          <td style="padding:10px 16px;font-size:14px;color:#5b6472;width:45%">${esc(label)}</td>
          <td style="padding:10px 16px;font-size:14px;color:${BRAND};font-weight:600">${esc(value)}</td>
        </tr>`,
          )
          .join('')}
      </table>`
    : '';

  const button = body.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr>
        <td style="background:${ACCENT};border-radius:8px">
          <a href="${esc(body.button.url)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:700;color:${BRAND};text-decoration:none">${esc(body.button.label)}</a>
        </td></tr></table>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(body.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#eef0f3;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${esc(body.preview)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#eef0f3">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
      <tr><td style="background:${BRAND};padding:20px 28px">
        <img src="${esc(logoUrl)}" alt="Skolopals" height="40" style="display:block;height:40px;border:0">
      </td></tr>
      <tr><td style="padding:28px;font-size:15px;line-height:1.6;color:#1f2733">
        <p style="margin:0 0 16px">${esc(greeting)}</p>
        ${body.paragraphs.map((p) => `<p style="margin:0 0 16px">${p}</p>`).join('\n        ')}
        ${details}
        ${button}
        <p style="margin:0">Kind regards,<br>The Skolopals team</p>
      </td></tr>
      <tr><td style="padding:18px 28px;background:#f6f7f9;font-size:12px;line-height:1.6;color:#5b6472">
        You're receiving this because you have an account with ${CENTRE}.<br>
        Questions? Reply to this email or write to <a href="mailto:${esc(ctx.replyTo)}" style="color:#5b6472">${esc(ctx.replyTo)}</a>.
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  const text = [
    greeting,
    '',
    ...body.textParagraphs.flatMap((p) => [p, '']),
    ...(body.details?.length ? [...body.details.map(([l, v]) => `${l}: ${v}`), ''] : []),
    ...(body.button ? [`${body.button.label}: ${body.button.url}`, ''] : []),
    'Kind regards,',
    'The Skolopals team',
    '',
    '--',
    `You're receiving this because you have an account with ${CENTRE}.`,
    `Questions? Reply to this email or write to ${ctx.replyTo}.`,
  ].join('\n');

  return { subject: body.subject, html, text };
}
