import { TEMPLATES } from './index.js';
import { esc, longDate, rands } from './layout.js';

const ctx = {
  clientSiteUrl: 'https://www.skolopalsedu.co.za',
  adminSiteUrl: 'https://admin.skolopalsedu.co.za',
  replyTo: 'info@skolopalsedu.co.za',
  firstName: 'Thandi',
};
function tpl(key: string) {
  const renderer = TEMPLATES[key];
  if (!renderer) throw new Error(`no template ${key}`);
  return renderer;
}

const payshap = { payshapId: '0821234567', accountName: 'Skolopals Tutoring Centre', bankName: 'FNB', instructions: '' };

describe('email formatting', () => {
  it('formats money like the portal', () => {
    expect(rands(123400)).toBe('R1 234.00');
    expect(rands(45000)).toBe('R450.00');
  });

  it('formats a date-only value without shifting the day', () => {
    expect(longDate('2026-12-12')).toBe('Sat 12 Dec 2026');
  });

  it('escapes HTML', () => {
    expect(esc(`<b>"Tom" & 'Jerry'</b>`)).toBe('&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;');
  });
});

describe('email templates', () => {
  it('enrolment_accepted: amount, pay-by date, PayShap reference and a link to the invoice', () => {
    const e = tpl('enrolment_accepted')(
      { learnerFirstName: 'Thabo', invoiceNumber: 'INV-2026-0042', amountDueCents: 31500, payBy: '2026-12-21', payshap, invoiceId: 'inv-1' },
      ctx,
    );
    expect(e.subject).toBe("Thabo's application has been accepted");
    expect(e.text).toContain('Hi Thandi,');
    expect(e.text).toContain('R315.00 by Mon 21 Dec 2026');
    expect(e.text).toContain('Use INV-2026-0042 as the reference');
    expect(e.html).toContain('https://www.skolopalsedu.co.za/parent/account/inv-1');
  });

  it('invoice_issued: subject carries the amount and due date', () => {
    const e = tpl('invoice_issued')(
      { invoiceNumber: 'INV-2027-0001', totalCents: 45000, balanceCents: 45000, dueOn: '2027-01-01', learners: 'Thabo', payshap },
      ctx,
    );
    expect(e.subject).toBe('Invoice INV-2027-0001 from Skolopals: R450.00 due Fri 1 Jan 2027');
    expect(e.text).not.toContain('Still to pay');
    expect(e.html).toContain('/parent/account');
  });

  it('admin_new_tutor_application: links to the application in the admin app', () => {
    const e = tpl('admin_new_tutor_application')({ applicationId: 'app-1', applicantName: 'Zanele Mthembu', city: 'Brits' }, ctx);
    expect(e.subject).toBe('New tutor application: Zanele Mthembu');
    expect(e.html).toContain('https://admin.skolopalsedu.co.za/admin/tutor-applications/app-1');
  });

  it('learner_password_help: links to the learner page where the parent sets the password', () => {
    const e = tpl('learner_password_help')({ learnerId: 'l-1', learnerFirstName: 'Thabo', studentNumber: 'SK26-0042' }, ctx);
    expect(e.subject).toBe('Thabo needs a new password');
    expect(e.html).toContain('https://www.skolopalsedu.co.za/parent/learners/l-1');
  });

  it('escapes database values in the HTML', () => {
    const e = tpl('admin_new_tutor_application')({ applicationId: 'x', applicantName: '<script>alert(1)</script>' }, ctx);
    expect(e.html).not.toContain('<script>');
  });

  it('falls back to "Hello," when the recipient has no name', () => {
    const e = tpl('admin_new_tutor_application')({ applicationId: 'x', applicantName: 'A' }, { ...ctx, firstName: '' });
    expect(e.text.startsWith('Hello,')).toBe(true);
  });
});
