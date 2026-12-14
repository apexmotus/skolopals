/**
 * Live check of the email dispatcher against the local schema: the real EmailRepository (its
 * service_role transactions and private.claim_emails) and EmailDispatchService in log mode. Only
 * Resend is absent. The repository commits as it goes, so instead of rolling back, this script
 * removes its own rows at the end.
 *
 * Usage: `DATABASE_URL=postgresql://$(whoami)@localhost:5432/skolopals_dev tsx scripts/email-smoke.ts`
 */
import type { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import type { EnvConfig } from '../src/config/env.schema.js';
import { EmailDispatchService } from '../src/modules/email/email-dispatch.service.js';
import { EmailRepository } from '../src/modules/email/email.repository.js';
import type { ResendClient } from '../src/modules/email/resend.client.js';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`  PASS  ${message}`);
}

const PARENT = 'aaaaaaaa-0000-0000-0000-0000000000e1';
const LEARNER = 'aaaaaaaa-0000-0000-0000-0000000000e2';
const KEY = 'email-smoke';

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const env: Partial<EnvConfig> = {
    EMAIL_MODE: 'log',
    CLIENT_SITE_URL: 'https://www.skolopalsedu.co.za',
    ADMIN_SITE_URL: 'https://admin.skolopalsedu.co.za',
    EMAIL_REPLY_TO: 'info@skolopalsedu.co.za',
    EMAIL_SEND_INTERVAL_MS: 0,
  };
  const config = { getOrThrow: (k: keyof EnvConfig) => env[k] } as unknown as ConfigService<EnvConfig, true>;
  const resend = {
    send: () => {
      throw new Error('log mode must never call Resend');
    },
  } as unknown as ResendClient;
  const service = new EmailDispatchService(new EmailRepository(pool), resend, config);

  try {
    await pool.query(
      `insert into auth.users (id, email, raw_user_meta_data) values
         ($1, 'Parent@Example.com', '{"full_name":"Thandi Mokoena"}'),
         ($2, 'sk26-0042@id.skolopalsedu.co.za', '{"full_name":"Thabo Mokoena"}')`,
      [PARENT, LEARNER],
    );
    await pool.query(
      `select private.enqueue_email($1::uuid[], 'admin_new_tutor_application',
         '{"applicationId":"app-1","applicantName":"Zanele Mthembu"}', $2)`,
      [[PARENT, LEARNER], KEY],
    );

    console.log('\n=== dispatch (log mode) ===');
    const first = await service.dispatch();
    assert(first.logged === 1 && first.skipped === 1, `one logged, one skipped (${JSON.stringify(first)})`);

    const { rows } = await pool.query<{ recipient_id: string; status: string; to_email: string | null; subject: string | null; html: string | null }>(
      `select recipient_id, status, to_email, subject, html from public.email_outbox where idempotency_key like $1 || ':%'`,
      [KEY],
    );
    const parent = rows.find((r) => r.recipient_id === PARENT);
    const learner = rows.find((r) => r.recipient_id === LEARNER);
    assert(parent?.status === 'logged', 'the parent row is logged');
    assert(parent?.to_email === 'parent@example.com', 'the address is resolved from auth.users, lower-cased');
    assert(parent?.subject === 'New tutor application: Zanele Mthembu', 'the rendered subject is stored');
    assert(Boolean(parent?.html?.includes('Hi Thandi,')), 'the rendered HTML is stored, greeting by first name');
    assert(learner?.status === 'skipped', 'a learner login address is never mailed');

    const second = await service.dispatch();
    assert(second.logged + second.skipped === 0, 'a second run finds nothing to do');

    const lease = await pool.query<{ locked_until: Date | null }>('select locked_until from public.email_dispatch_lease');
    assert(lease.rows[0]?.locked_until === null, 'the lease is released');
  } finally {
    await pool.query(`delete from public.email_outbox where idempotency_key like $1 || ':%'`, [KEY]);
    await pool.query('delete from auth.users where id = any($1::uuid[])', [[PARENT, LEARNER]]);
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
