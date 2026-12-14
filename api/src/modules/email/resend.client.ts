import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../config/env.schema.js';

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend tag, for filtering in its dashboard. */
  template: string;
  /** The outbox row id: Resend sends a repeated key only once (24 h), so a retried row never doubles. */
  idempotencyKey: string;
}

/** A refusal from Resend, or a network failure (`status` 0). */
export class ResendError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ResendError';
  }

  /** 429, 5xx and network failures are worth another try; any other 4xx is not. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

const RESEND_URL = 'https://api.resend.com/emails';

/**
 * The one call this API makes to Resend (POST /emails). Plain fetch rather than the SDK: it is a
 * single endpoint, and fetch exposes the HTTP status the retry rule needs.
 */
@Injectable()
export class ResendClient {
  constructor(private readonly config: ConfigService<EnvConfig, true>) {}

  async send(email: OutgoingEmail): Promise<{ id: string }> {
    const apiKey = this.config.get('RESEND_API_KEY', { infer: true });
    if (!apiKey) throw new ResendError(0, 'RESEND_API_KEY is not set');

    let res: Response;
    try {
      res = await fetch(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': email.idempotencyKey,
        },
        body: JSON.stringify({
          from: this.config.getOrThrow('EMAIL_FROM', { infer: true }),
          to: [email.to],
          reply_to: this.config.getOrThrow('EMAIL_REPLY_TO', { infer: true }),
          subject: email.subject,
          html: email.html,
          text: email.text,
          tags: [{ name: 'template', value: email.template }],
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new ResendError(0, err instanceof Error ? err.message : String(err));
    }

    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok || !body.id) {
      throw new ResendError(res.status, body.message ?? body.name ?? `HTTP ${res.status}`);
    }
    return { id: body.id };
  }
}
