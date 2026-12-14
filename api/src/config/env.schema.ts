import { z } from 'zod';

/**
 * Single source of truth for environment variables. Validated once at boot;
 * the process exits with a readable message if validation fails.
 *
 * Adapted from the generic spec's §8.1 table for Postgres/Supabase (see
 * docs/nestjs-api-plan/04-phase0-schema-port-and-cutover-strategy.md and
 * 05-phase1-scaffold-infrastructure.md task 2): no DB_SERVER/DB_NAME/SQL-auth
 * vars, no JWT_ACCESS_SECRET/JWT_REFRESH_TTL_DAYS (Supabase Auth issues
 * tokens, this API only verifies them), no SENDGRID_* vars, no TZ_DEFAULT.
 */
const booleanString = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(fallback)
    .transform((v) => v === 'true');

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),

  // Supabase's DIRECT connection string (port 5432, session mode) by default —
  // see phase0 §1. Swapping to the 6543 Supavisor transaction pooler is a
  // same-shape connection string, no code change required (rls-context.ts's
  // set_config(..., true)/SET LOCAL ROLE are already transaction-scoped);
  // switch if Supabase's dashboard shows this project approaching its
  // connection limit under real Vercel traffic.
  DATABASE_URL: z.string().min(1),
  DB_POOL_MAX: z.coerce.number().int().positive().default(20),
  DB_POOL_MIN: z.coerce.number().int().nonnegative().default(2),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  DB_SSL: booleanString('true'),

  // JwtAuthGuard verifies Supabase-issued access tokens against the project's
  // JWKS endpoint (<SUPABASE_URL>/auth/v1/.well-known/jwks.json; ES256/RS256).
  // The legacy shared secret is only needed if the project's *current* signing
  // key is still the HS256 "Legacy JWT secret" (dashboard → JWT Keys).
  SUPABASE_JWT_SECRET: z.string().min(32).optional(),

  // Same Supabase project as DATABASE_URL. Scoped to common/file-storage/
  // (signed URLs for the tutor-documents bucket), common/supabase-admin/
  // (admin user invitations), and one-off admin scripts only.
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  // Target portal origins for user invitation links (admin vs client roles).
  ADMIN_SITE_URL: z.url().default('https://skolopals-admin.vercel.app'),
  CLIENT_SITE_URL: z.url().default('https://skolopals-web.vercel.app'),

  CORS_ORIGINS: z.string().min(1),

  THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(120),

  SWAGGER_ENABLED: booleanString('false'),

  // Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` to the
  // /internal/jobs endpoints (api/vercel.json). Unset: those endpoints refuse
  // every call, so a forgotten secret fails closed.
  CRON_SECRET: z.string().min(16).optional(),

  // Caching is enabled per 01-app-definition.md §1.2; required.
  REDIS_URL: z.string().min(1),

  // Email (docs/SPEC-2026-12-email-notifications.md §7.4). `log` renders and
  // records every email in public.email_outbox but never calls Resend; it is
  // the default, so an environment that forgot to set this fails safe. Only
  // production sets `send`, and then RESEND_API_KEY is required (below).
  EMAIL_MODE: z.enum(['log', 'send']).default('log'),
  RESEND_API_KEY: z.string().startsWith('re_').optional(),
  EMAIL_FROM: z.string().min(3).default('Skolopals <notifications@skolopalsedu.co.za>'),
  EMAIL_REPLY_TO: z.email().default('info@skolopalsedu.co.za'),
  // Resend free plan: 100/day, 3,000/month. Emails past a cap wait in the queue
  // for the next UTC day/month instead of failing. 0 = no cap.
  EMAIL_DAILY_CAP: z.coerce.number().int().nonnegative().default(95),
  EMAIL_MONTHLY_CAP: z.coerce.number().int().nonnegative().default(2900),
  // Pause between sends, under Resend's 2-requests-per-second limit.
  EMAIL_SEND_INTERVAL_MS: z.coerce.number().int().nonnegative().default(600),
}).refine((env) => env.EMAIL_MODE !== 'send' || Boolean(env.RESEND_API_KEY), {
  path: ['RESEND_API_KEY'],
  message: 'required when EMAIL_MODE=send',
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    console.error(`Invalid environment configuration:\n${issues}`);
    process.exit(1);
  }
  return result.data;
}
