import { type EmailContext, type RenderedEmail, esc, longDate, rands, render } from './layout.js';

/**
 * One renderer per `email_outbox.template` key. The payload is what the queueing trigger in
 * db/migrations/20261214000001_email_outbox.sql put there; read it defensively, since an old row
 * can outlive a payload change.
 */
type Payload = Record<string, unknown>;
type Renderer = (payload: Payload, ctx: EmailContext) => RenderedEmail;

interface Payshap {
  payshapId?: string;
  accountName?: string;
  bankName?: string;
  instructions?: string;
}

function str(value: unknown): string {
  if (typeof value === 'string') return value;
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

/** How to pay with PayShap, or a pointer to the portal when no settings are in effect. */
function payshapLines(payshap: unknown, reference: string): { html: string; text: string } {
  const p = (payshap ?? {}) as Payshap;
  if (!p.payshapId) {
    return {
      html: 'You can see how to pay in your Skolopals account.',
      text: 'You can see how to pay in your Skolopals account.',
    };
  }
  const to = [p.accountName, p.bankName].filter(Boolean).join(', ');
  const text =
    `Pay with PayShap to ${p.payshapId}${to ? ` (${to})` : ''}. Use ${reference} as the reference, ` +
    'then upload your proof of payment in your Skolopals account.' +
    (p.instructions ? ` ${p.instructions}` : '');
  const html =
    `Pay with PayShap to <strong>${esc(p.payshapId)}</strong>${to ? ` (${esc(to)})` : ''}. ` +
    `Use <strong>${esc(reference)}</strong> as the reference, then upload your proof of payment in your Skolopals account.` +
    (p.instructions ? ` ${esc(p.instructions)}` : '');
  return { html, text };
}

/** The invoice in the parent portal (the dispatcher adds `invoiceId` from the outbox row). */
function invoiceUrl(payload: Payload, ctx: EmailContext): string {
  const id = str(payload.invoiceId);
  return id ? `${ctx.clientSiteUrl}/parent/account/${encodeURIComponent(id)}` : `${ctx.clientSiteUrl}/parent/account`;
}

/** P2: an application is accepted; the offer invoice is due within 7 days. */
const enrolmentAccepted: Renderer = (payload, ctx) => {
  const learner = str(payload.learnerFirstName) || 'Your child';
  const invoice = str(payload.invoiceNumber);
  const amount = rands(payload.amountDueCents);
  const payBy = longDate(payload.payBy);
  const pay = payshapLines(payload.payshap, invoice);
  return render(
    {
      subject: `${learner}'s application has been accepted`,
      preview: `Please pay ${amount} by ${payBy} to secure the place.`,
      paragraphs: [
        `Good news: <strong>${esc(learner)}</strong>'s application to Skolopals has been accepted.`,
        `To secure the place, please pay <strong>${esc(amount)}</strong> by <strong>${esc(payBy)}</strong>. ` +
          'If we have not received payment by then, the offer lapses.',
        pay.html,
      ],
      textParagraphs: [
        `Good news: ${learner}'s application to Skolopals has been accepted.`,
        `To secure the place, please pay ${amount} by ${payBy}. If we have not received payment by then, the offer lapses.`,
        pay.text,
      ],
      details: [
        ['Invoice', invoice],
        ['Amount due', amount],
        ['Pay by', payBy],
      ],
      button: { label: 'View invoice & pay', url: invoiceUrl(payload, ctx) },
    },
    ctx,
  );
};

/** P6: every issued invoice other than an offer invoice. */
const invoiceIssued: Renderer = (payload, ctx) => {
  const invoice = str(payload.invoiceNumber);
  const total = rands(payload.totalCents);
  const balance = rands(payload.balanceCents ?? payload.totalCents);
  const dueOn = longDate(payload.dueOn);
  const learners = str(payload.learners);
  const period =
    payload.periodStart && payload.periodEnd
      ? `${longDate(payload.periodStart)} to ${longDate(payload.periodEnd)}`
      : '';
  const pay = payshapLines(payload.payshap, invoice);
  const details: [string, string][] = [['Invoice', invoice]];
  if (learners) details.push(['For', learners]);
  if (period) details.push(['Period', period]);
  details.push(['Total', total]);
  if (balance !== total) details.push(['Still to pay', balance]);
  details.push(['Due', dueOn]);
  return render(
    {
      subject: `Invoice ${invoice} from Skolopals: ${balance} due ${dueOn}`,
      preview: `${balance} due ${dueOn}.`,
      paragraphs: [
        `Your invoice <strong>${esc(invoice)}</strong>${learners ? ` for ${esc(learners)}` : ''} is ready. ` +
          `Please pay <strong>${esc(balance)}</strong> by <strong>${esc(dueOn)}</strong>.`,
        pay.html,
      ],
      textParagraphs: [
        `Your invoice ${invoice}${learners ? ` for ${learners}` : ''} is ready. Please pay ${balance} by ${dueOn}.`,
        pay.text,
      ],
      details,
      button: { label: 'View & pay', url: invoiceUrl(payload, ctx) },
    },
    ctx,
  );
};

/** A1: a new tutor application, to every active `admin`. */
const adminNewTutorApplication: Renderer = (payload, ctx) => {
  const name = str(payload.applicantName) || 'Someone';
  const where = [str(payload.city), str(payload.province)].filter(Boolean).join(', ');
  return render(
    {
      subject: `New tutor application: ${name}`,
      preview: `${name} applied to teach at Skolopals.`,
      paragraphs: [
        `<strong>${esc(name)}</strong>${where ? ` from ${esc(where)}` : ''} has applied to teach at Skolopals.`,
        'Open the application to check their documents and references.',
      ],
      textParagraphs: [
        `${name}${where ? ` from ${where}` : ''} has applied to teach at Skolopals.`,
        'Open the application to check their documents and references.',
      ],
      button: {
        label: 'Review the application',
        url: `${ctx.adminSiteUrl}/admin/tutor-applications/${encodeURIComponent(str(payload.applicationId))}`,
      },
    },
    ctx,
  );
};

/** A learner asked for a new password on apps/learner; their parents set it. */
const learnerPasswordHelp: Renderer = (payload, ctx) => {
  const learner = str(payload.learnerFirstName) || 'Your child';
  const studentId = str(payload.studentNumber);
  return render(
    {
      subject: `${learner} needs a new password`,
      preview: `${learner} asked for a new password on the Skolopals learner site.`,
      paragraphs: [
        `<strong>${esc(learner)}</strong>${studentId ? ` (Student ID ${esc(studentId)})` : ''} asked for a new password on the Skolopals learner site.`,
        `Learners don't have their own email with us, so you set it: open ${esc(learner)}'s page and choose a new password.`,
        "If this wasn't them, you can ignore this email. Their password hasn't changed.",
      ],
      textParagraphs: [
        `${learner}${studentId ? ` (Student ID ${studentId})` : ''} asked for a new password on the Skolopals learner site.`,
        `Learners don't have their own email with us, so you set it: open ${learner}'s page and choose a new password.`,
        "If this wasn't them, you can ignore this email. Their password hasn't changed.",
      ],
      button: {
        label: `Set ${learner}'s password`,
        url: `${ctx.clientSiteUrl}/parent/learners/${encodeURIComponent(str(payload.learnerId))}`,
      },
    },
    ctx,
  );
};

export const TEMPLATES: Record<string, Renderer> = {
  enrolment_accepted: enrolmentAccepted,
  invoice_issued: invoiceIssued,
  admin_new_tutor_application: adminNewTutorApplication,
  learner_password_help: learnerPasswordHelp,
};

export type { EmailContext, RenderedEmail } from './layout.js';
