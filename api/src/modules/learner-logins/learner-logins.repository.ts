import { Injectable } from '@nestjs/common';
import { p } from '../../database/sp-param.js';
import { StoredProcRunner } from '../../database/stored-proc.runner.js';

/** What `private.learner_login` returns (`db/migrations/20261203000001_student_ids.sql`). */
export interface LearnerLoginRow {
  learnerId: string;
  fullName: string;
  studentNumber: string | null;
  profileId: string | null;
  loginEnabledByDefault: boolean;
  status: 'none' | 'active' | 'disabled';
  lastSignInAt: string | null;
}

@Injectable()
export class LearnerLoginsRepository {
  constructor(private readonly sp: StoredProcRunner) {}

  /** The learner's guardians and admins only; anyone else gets 404 from the function itself. */
  async get(learnerId: string): Promise<LearnerLoginRow> {
    const row = await this.sp.queryOne<{ learner_login: LearnerLoginRow }>('private.learner_login', [
      p.uuid('p_learner_id', learnerId),
    ]);
    if (!row) throw new Error('private.learner_login unexpectedly returned no row');
    return row.learner_login;
  }

  /**
   * Tells the learner's parents they asked for a new password (in-app and by email), at most once
   * a day. Runs as anon; says nothing about whether the Student ID exists
   * (db/migrations/20261214000001_email_outbox.sql).
   */
  async requestPasswordHelp(studentNumber: string): Promise<void> {
    await this.sp.executeNonQuery('private.request_learner_password_help', [
      p.text('p_student_number', studentNumber),
    ]);
  }
}
