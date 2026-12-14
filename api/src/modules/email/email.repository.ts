import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../database/database.constants.js';

/** A row handed out by `private.claim_emails`, already marked 'sending'. */
export interface ClaimedEmail {
  id: string;
  template: string;
  payload: Record<string, unknown>;
  invoice_id: string | null;
  attempts: number;
  recipient_id: string | null;
  to_email: string | null;
  full_name: string | null;
}

export type FinalStatus = 'sent' | 'logged' | 'failed' | 'skipped';

/**
 * The outbox, read and written as `service_role` (db/migrations/20261214000001_email_outbox.sql).
 * Not through StoredProcRunner: that runs every call as `anon` or `authenticated`, and neither
 * may see the outbox or recipients' addresses. The dispatcher has no user, so there are no
 * claims to carry; each call is its own short transaction.
 */
@Injectable()
export class EmailRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** One dispatcher at a time. False when another run holds the lease. */
  async takeLease(seconds: number): Promise<boolean> {
    const r = await this.asService((c) =>
      c.query(
        `update public.email_dispatch_lease
            set locked_until = now() + make_interval(secs => $1)
          where id = 1 and (locked_until is null or locked_until < now())`,
        [seconds],
      ),
    );
    return r.rowCount === 1;
  }

  async releaseLease(): Promise<void> {
    await this.asService((c) => c.query('update public.email_dispatch_lease set locked_until = null where id = 1'));
  }

  /** Emails that reached Resend since a moment: what the daily and monthly caps count. */
  async countSentSince(since: Date): Promise<number> {
    const r = await this.asService((c) =>
      c.query<{ n: string }>(
        `select count(*) as n from public.email_outbox
          where sent_at >= $1 and status in ('sent', 'delivered', 'bounced', 'complained')`,
        [since],
      ),
    );
    return Number(r.rows[0]?.n ?? 0);
  }

  /** Holds every due row back until `until` (a cap was reached). */
  async deferDue(until: Date): Promise<number> {
    const r = await this.asService((c) =>
      c.query(
        `update public.email_outbox set next_attempt_at = $1
          where status = 'queued' and next_attempt_at < $1`,
        [until],
      ),
    );
    return r.rowCount ?? 0;
  }

  async claim(limit: number): Promise<ClaimedEmail[]> {
    const r = await this.asService((c) =>
      c.query<ClaimedEmail>('select * from private.claim_emails(p_limit := $1)', [limit]),
    );
    return r.rows;
  }

  async finish(
    id: string,
    status: FinalStatus,
    fields: { toEmail?: string | null; subject?: string; html?: string; providerMessageId?: string; error?: string },
  ): Promise<void> {
    await this.asService((c) =>
      c.query(
        `update public.email_outbox
            set status = $2,
                to_email = coalesce($3, to_email),
                subject = coalesce($4, subject),
                html = coalesce($5, html),
                provider_message_id = coalesce($6, provider_message_id),
                last_error = $7,
                attempts = attempts + case when $2 in ('sent', 'failed') then 1 else 0 end,
                sent_at = case when $2 = 'sent' then now() else sent_at end,
                locked_until = null,
                status_changed_at = now()
          where id = $1`,
        [id, status, fields.toEmail ?? null, fields.subject ?? null, fields.html ?? null,
         fields.providerMessageId ?? null, fields.error ?? null],
      ),
    );
  }

  /** Back in the queue after a temporary failure. */
  async retryLater(id: string, at: Date, error: string, rendered: { toEmail: string; subject: string; html: string }): Promise<void> {
    await this.asService((c) =>
      c.query(
        `update public.email_outbox
            set status = 'queued', attempts = attempts + 1, next_attempt_at = $2, last_error = $3,
                to_email = $4, subject = $5, html = $6, locked_until = null, status_changed_at = now()
          where id = $1`,
        [id, at, error, rendered.toEmail, rendered.subject, rendered.html],
      ),
    );
  }

  private async asService<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query(`begin; select set_config('role', 'service_role', true)`);
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}
