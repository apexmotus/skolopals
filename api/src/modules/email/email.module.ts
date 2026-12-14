import { Module } from '@nestjs/common';
import { EmailDispatchService } from './email-dispatch.service.js';
import { EmailRepository } from './email.repository.js';
import { ResendClient } from './resend.client.js';

/**
 * Email notifications (docs/SPEC-2026-12-email-notifications.md). The database queues emails in
 * public.email_outbox; this module renders and sends them. The dispatcher's HTTP entry point is
 * GET /internal/jobs/email-dispatch in JobsController.
 */
@Module({
  providers: [EmailDispatchService, EmailRepository, ResendClient],
  exports: [EmailDispatchService],
})
export class EmailModule {}
