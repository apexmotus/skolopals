import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../config/env.schema.js';
import { type ClaimedEmail, EmailRepository } from './email.repository.js';
import { ResendClient, ResendError } from './resend.client.js';
import { TEMPLATES } from './templates/index.js';

export interface DispatchResult {
  busy?: true;
  mode: 'log' | 'send';
  sent: number;
  logged: number;
  failed: number;
  skipped: number;
  retrying: number;
  /** Rows held back for the next day or month by a cap. */
  deferred: number;
}

/** Learner logins (packages/shared/src/student-id.ts): synthetic, null MX, never mailed. */
const NEVER_MAILED = /@id\.skolopalsedu\.co\.za$/i;

/** After the 1st, 2nd, … temporary failure (SPEC §7.1); the 6th failure is final. */
const BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 6 * 3_600_000];
const MAX_ATTEMPTS = 6;

const BATCH = 25;
const LEASE_SECONDS = 90;
/** Stop claiming after this long; the 2-minute sweep picks up the rest. */
const WORK_BUDGET_MS = 45_000;

/**
 * Sends (EMAIL_MODE=send) or only records (log) the emails queued in public.email_outbox
 * (docs/SPEC-2026-12-email-notifications.md §7.1). Called by the database's pg_net ping after a
 * commit that queued email, by the 2-minute pg_cron sweep, and by the daily Vercel Cron backstop.
 * Safe to call at any time and concurrently: one run holds the lease, the others return busy.
 */
@Injectable()
export class EmailDispatchService {
  private readonly logger = new Logger(EmailDispatchService.name);

  constructor(
    private readonly repo: EmailRepository,
    private readonly resend: ResendClient,
    private readonly config: ConfigService<EnvConfig, true>,
  ) {}

  private get mode(): 'log' | 'send' {
    return this.config.getOrThrow('EMAIL_MODE', { infer: true });
  }

  async dispatch(): Promise<DispatchResult> {
    const result: DispatchResult = { mode: this.mode, sent: 0, logged: 0, failed: 0, skipped: 0, retrying: 0, deferred: 0 };
    if (!(await this.repo.takeLease(LEASE_SECONDS))) return { ...result, busy: true };

    try {
      const started = Date.now();
      while (Date.now() - started < WORK_BUDGET_MS) {
        let limit = BATCH;
        if (this.mode === 'send') {
          const room = await this.roomUnderCaps();
          if (room.left <= 0) {
            result.deferred += await this.repo.deferDue(room.resetsAt);
            this.logger.warn(`email cap reached; queued emails held until ${room.resetsAt.toISOString()}`);
            break;
          }
          limit = Math.min(limit, room.left);
        }

        const rows = await this.repo.claim(limit);
        if (rows.length === 0) break;
        for (const row of rows) {
          const outcome = await this.process(row);
          result[outcome] += 1;
        }
      }
    } finally {
      await this.repo.releaseLease();
    }

    const { sent, logged, failed, skipped, retrying, deferred } = result;
    if (sent + logged + failed + skipped + retrying + deferred > 0) {
      this.logger.log(
        `email dispatch (${result.mode}): ${sent} sent, ${logged} logged, ${failed} failed, ` +
          `${skipped} skipped, ${retrying} retrying, ${deferred} deferred`,
      );
    }
    return result;
  }

  private async process(row: ClaimedEmail): Promise<'sent' | 'logged' | 'failed' | 'skipped' | 'retrying'> {
    const to = row.to_email?.trim().toLowerCase() ?? '';
    if (!to || NEVER_MAILED.test(to)) {
      await this.repo.finish(row.id, 'skipped', { toEmail: to || null, error: to ? 'Learner login address' : 'No email address' });
      return 'skipped';
    }

    const renderer = TEMPLATES[row.template];
    if (!renderer) {
      await this.repo.finish(row.id, 'failed', { toEmail: to, error: `Unknown template "${row.template}"` });
      return 'failed';
    }

    const firstName = row.full_name?.trim().split(/\s+/)[0] ?? '';
    const rendered = renderer(
      { ...row.payload, invoiceId: row.invoice_id ?? undefined },
      {
        clientSiteUrl: trimSlash(this.config.getOrThrow('CLIENT_SITE_URL', { infer: true })),
        adminSiteUrl: trimSlash(this.config.getOrThrow('ADMIN_SITE_URL', { infer: true })),
        replyTo: this.config.getOrThrow('EMAIL_REPLY_TO', { infer: true }),
        firstName,
      },
    );

    if (this.mode === 'log') {
      await this.repo.finish(row.id, 'logged', { toEmail: to, subject: rendered.subject, html: rendered.html });
      return 'logged';
    }

    try {
      const { id } = await this.resend.send({
        to,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        template: row.template,
        idempotencyKey: row.id,
      });
      await this.repo.finish(row.id, 'sent', { toEmail: to, subject: rendered.subject, html: rendered.html, providerMessageId: id });
      await sleep(this.config.getOrThrow('EMAIL_SEND_INTERVAL_MS', { infer: true }));
      return 'sent';
    } catch (err) {
      const error = err instanceof ResendError ? err : new ResendError(0, String(err));
      const attempt = row.attempts + 1;
      if (!error.retryable || attempt >= MAX_ATTEMPTS) {
        this.logger.error(`email ${row.id} (${row.template}) failed: ${error.status} ${error.message}`);
        await this.repo.finish(row.id, 'failed', {
          toEmail: to,
          subject: rendered.subject,
          html: rendered.html,
          error: `${error.status} ${error.message}`,
        });
        return 'failed';
      }
      const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length) - 1] ?? 6 * 3_600_000;
      await this.repo.retryLater(row.id, new Date(Date.now() + wait), `${error.status} ${error.message}`, {
        toEmail: to,
        subject: rendered.subject,
        html: rendered.html,
      });
      return 'retrying';
    }
  }

  /** How many more may go today and this month, and when the tighter cap resets (UTC, like Resend). */
  private async roomUnderCaps(): Promise<{ left: number; resetsAt: Date }> {
    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const nextDay = new Date(dayStart.getTime() + 86_400_000);
    const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

    const dailyCap = this.config.getOrThrow('EMAIL_DAILY_CAP', { infer: true });
    const monthlyCap = this.config.getOrThrow('EMAIL_MONTHLY_CAP', { infer: true });
    const dayLeft = dailyCap > 0 ? dailyCap - (await this.repo.countSentSince(dayStart)) : Infinity;
    const monthLeft = monthlyCap > 0 ? monthlyCap - (await this.repo.countSentSince(monthStart)) : Infinity;

    if (monthLeft <= 0) return { left: 0, resetsAt: nextMonth };
    if (dayLeft <= 0) return { left: 0, resetsAt: nextDay };
    return { left: Math.min(dayLeft, monthLeft), resetsAt: nextDay };
  }
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}
