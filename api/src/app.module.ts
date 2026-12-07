import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import type { EnvConfig } from './config/env.schema.js';
import { AppConfigModule } from './config/config.module.js';
import { AptitudeModule } from './modules/aptitude/aptitude.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { LearnerDocumentsModule } from './modules/learner-documents/learner-documents.module.js';
import { LearnerLoginsModule } from './modules/learner-logins/learner-logins.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { AssessmentModule } from './modules/assessment/assessment.module.js';
import { AttendanceModule } from './modules/attendance/attendance.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { CommonModule } from './common/common.module.js';
import { CommunicationModule } from './modules/communication/communication.module.js';
import { ConsentModule } from './modules/consent/consent.module.js';
import { DatabaseModule } from './database/database.module.js';
import { EnquiriesModule } from './modules/enquiries/enquiries.module.js';
import { EnrolmentModule } from './modules/enrolment/enrolment.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { PackagesModule } from './modules/packages/packages.module.js';
import { PeopleModule } from './modules/people/people.module.js';
import { ProgrammesModule } from './modules/programmes/programmes.module.js';
import { ProgressReportModule } from './modules/progress-reports/progress-report.module.js';
import { ReferenceModule } from './modules/reference/reference.module.js';
import { ResourcesModule } from './modules/resources/resources.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { TimetableModule } from './modules/timetable/timetable.module.js';
import { TutorApplicationsModule } from './modules/tutor-applications/tutor-applications.module.js';
import { TutorsModule } from './modules/tutors/tutors.module.js';
import { UploadsModule } from './modules/uploads/uploads.module.js';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvConfig, true>) => ({
        pinoHttp: {
          level: config.getOrThrow('LOG_LEVEL', { infer: true }),
          transport:
            config.getOrThrow('NODE_ENV', { infer: true }) === 'development'
              ? { target: 'pino-pretty' }
              : undefined,
          redact: {
            // Vercel injects its own bearer-like tokens on every request (OIDC token,
            // proxy signature, and the same signature duplicated inside `forwarded`) —
            // same sensitivity class as `authorization`, and their sheer length was
            // also blowing past log-viewer truncation limits, hiding the actual error
            // on every request log line.
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              "req.headers['x-vercel-oidc-token']",
              "req.headers['x-vercel-proxy-signature']",
              'req.headers.forwarded',
              '*.password',
              '*.passwordHash',
              '*.refreshToken',
            ],
            censor: '[redacted]',
          },
        },
      }),
    }),
    DatabaseModule,
    CommonModule,
    HealthModule,
    ReferenceModule,
    PeopleModule,
    TutorsModule,
    TutorApplicationsModule,
    PackagesModule,
    EnrolmentModule,
    AptitudeModule,
    LearnerDocumentsModule,
    PaymentsModule,
    LearnerLoginsModule,
    JobsModule,
    TimetableModule,
    AttendanceModule,
    ProgrammesModule,
    AssessmentModule,
    ProgressReportModule,
    BillingModule,
    ConsentModule,
    EnquiriesModule,
    CommunicationModule,
    ResourcesModule,
    ReviewsModule,
    FinanceModule,
    UploadsModule,
  ],
})
export class AppModule {}
