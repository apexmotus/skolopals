import type { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../config/env.schema.js';
import { EmailDispatchService } from './email-dispatch.service.js';
import type { ClaimedEmail, EmailRepository } from './email.repository.js';
import { type ResendClient, ResendError } from './resend.client.js';

function row(over: Partial<ClaimedEmail> = {}): ClaimedEmail {
  return {
    id: 'row-1',
    template: 'admin_new_tutor_application',
    payload: { applicationId: 'app-1', applicantName: 'Zanele Mthembu' },
    invoice_id: null,
    attempts: 0,
    recipient_id: 'u-1',
    to_email: 'admin@example.com',
    full_name: 'Winnie Thobela',
    ...over,
  };
}

function setup(opts: { mode?: 'log' | 'send'; rows?: ClaimedEmail[]; sentToday?: number; send?: ResendClient['send'] } = {}) {
  const env: Partial<EnvConfig> = {
    EMAIL_MODE: opts.mode ?? 'send',
    CLIENT_SITE_URL: 'https://www.skolopalsedu.co.za/',
    ADMIN_SITE_URL: 'https://admin.skolopalsedu.co.za',
    EMAIL_REPLY_TO: 'info@skolopalsedu.co.za',
    EMAIL_DAILY_CAP: 95,
    EMAIL_MONTHLY_CAP: 2900,
    EMAIL_SEND_INTERVAL_MS: 0,
  };
  const config = { getOrThrow: (k: keyof EnvConfig) => env[k] } as unknown as ConfigService<EnvConfig, true>;
  let batches = [opts.rows ?? [row()]];
  const repo = {
    takeLease: vi.fn().mockResolvedValue(true),
    releaseLease: vi.fn().mockResolvedValue(undefined),
    countSentSince: vi.fn().mockResolvedValue(opts.sentToday ?? 0),
    deferDue: vi.fn().mockResolvedValue(3),
    claim: vi.fn(() => {
      const [next, ...rest] = batches;
      batches = rest;
      return Promise.resolve(next ?? []);
    }),
    finish: vi.fn().mockResolvedValue(undefined),
    retryLater: vi.fn().mockResolvedValue(undefined),
  };
  const resend = { send: vi.fn(opts.send ?? (() => Promise.resolve({ id: 're-1' }))) };
  const service = new EmailDispatchService(
    repo as unknown as EmailRepository,
    resend as unknown as ResendClient,
    config,
  );
  return { service, repo, resend };
}

describe('EmailDispatchService', () => {
  it('sends through Resend with the outbox id as the idempotency key', async () => {
    const { service, repo, resend } = setup();
    const result = await service.dispatch();
    expect(result.sent).toBe(1);
    expect(resend.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'admin@example.com', idempotencyKey: 'row-1', template: 'admin_new_tutor_application' }),
    );
    expect(repo.finish).toHaveBeenCalledWith('row-1', 'sent', expect.objectContaining({ providerMessageId: 're-1' }));
    expect(repo.releaseLease).toHaveBeenCalled();
  });

  it('log mode renders and records, and never calls Resend', async () => {
    const { service, repo, resend } = setup({ mode: 'log' });
    const result = await service.dispatch();
    expect(result.logged).toBe(1);
    expect(resend.send).not.toHaveBeenCalled();
    expect(repo.finish).toHaveBeenCalledWith(
      'row-1',
      'logged',
      expect.objectContaining({ subject: 'New tutor application: Zanele Mthembu' }),
    );
  });

  it('skips learner login addresses and recipients with no address', async () => {
    const { service, resend } = setup({
      rows: [row({ id: 'a', to_email: 'sk26-0042@id.skolopalsedu.co.za' }), row({ id: 'b', to_email: null })],
    });
    const result = await service.dispatch();
    expect(result.skipped).toBe(2);
    expect(resend.send).not.toHaveBeenCalled();
  });

  it('retries a rate limit or outage later', async () => {
    const { service, repo } = setup({ send: () => Promise.reject(new ResendError(429, 'Too many requests')) });
    const result = await service.dispatch();
    expect(result.retrying).toBe(1);
    expect(repo.retryLater).toHaveBeenCalledWith('row-1', expect.any(Date), '429 Too many requests', expect.anything());
  });

  it('fails a validation error at once, and gives up after the sixth attempt', async () => {
    const refused = setup({ send: () => Promise.reject(new ResendError(422, 'Invalid `to` field')) });
    expect((await refused.service.dispatch()).failed).toBe(1);

    const exhausted = setup({ rows: [row({ attempts: 5 })], send: () => Promise.reject(new ResendError(503, 'down')) });
    expect((await exhausted.service.dispatch()).failed).toBe(1);
    expect(exhausted.repo.retryLater).not.toHaveBeenCalled();
  });

  it('holds emails back once the daily cap is reached', async () => {
    const { service, repo } = setup({ sentToday: 95 });
    const result = await service.dispatch();
    expect(result.deferred).toBe(3);
    expect(repo.claim).not.toHaveBeenCalled();
  });

  it('does nothing while another run holds the lease', async () => {
    const { service, repo } = setup();
    repo.takeLease.mockResolvedValue(false);
    expect((await service.dispatch()).busy).toBe(true);
    expect(repo.claim).not.toHaveBeenCalled();
  });
});
