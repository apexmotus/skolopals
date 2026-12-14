import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { BusinessRuleException } from '../../common/exceptions/business-rule.exception.js';
import { REDIS_CLIENT } from '../../common/redis/redis.constants.js';
import { SupabaseAdminAuthService } from '../../common/supabase-admin/supabase-admin-auth.service.js';
import type { LearnerLoginDto } from './dto/learner-login.dto.js';
import { type LearnerLoginRow, LearnerLoginsRepository } from './learner-logins.repository.js';
import { learnerLoginEmail, normaliseStudentId } from './student-id.js';

/** SPEC §6.2: 5 attempts per 15 minutes per Student ID. */
export const SIGN_IN_LIMIT = 5;
export const SIGN_IN_WINDOW_MS = 15 * 60 * 1000;

/**
 * A learner's login (SPEC-2026-11-enrolment-payments-ux §6.2). The parent sets the password; no
 * password is ever generated, shown or stored. Every call first reads the learner through
 * `private.learner_login`, which is what checks the caller is a guardian of this learner or an admin.
 */
@Injectable()
export class LearnerLoginsManager {
  constructor(
    private readonly repo: LearnerLoginsRepository,
    private readonly adminAuth: SupabaseAdminAuthService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async get(learnerId: string): Promise<LearnerLoginDto> {
    return toDto(await this.repo.get(learnerId));
  }

  /** Creates the login the first time; afterwards changes the password and switches it back on. */
  async setPassword(learnerId: string, password: string): Promise<LearnerLoginDto> {
    const login = await this.repo.get(learnerId);
    if (!login.studentNumber) {
      throw new BusinessRuleException(
        'NO_STUDENT_ID',
        `${firstName(login.fullName)} gets a Student ID once their registration payment is confirmed.`,
      );
    }
    if (login.profileId) {
      await this.adminAuth.setPassword(login.profileId, password);
    } else {
      await this.adminAuth.createLearnerUser({
        email: learnerLoginEmail(login.studentNumber),
        password,
        learnerId,
      });
    }
    return toDto(await this.repo.get(learnerId));
  }

  /** Switches the login off (an auth ban). The Student ID and everything else stay. */
  async disable(learnerId: string): Promise<LearnerLoginDto> {
    const login = await this.repo.get(learnerId);
    if (login.profileId && login.status === 'active') {
      await this.adminAuth.setUserActive(login.profileId, false);
    }
    return toDto(await this.repo.get(learnerId));
  }

  /**
   * Counts a sign-in attempt for one Student ID (or email) before apps/learner tries the password,
   * and refuses past the limit. Per identifier, on top of Supabase Auth's own limits, so guessing
   * one child's password stays slow however many devices try.
   */
  async recordSignInAttempt(identifier: string): Promise<void> {
    const key = `skolopals:learner-sign-in:${normaliseStudentId(identifier) ?? identifier.trim().toLowerCase()}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.pexpire(key, SIGN_IN_WINDOW_MS);
    if (count > SIGN_IN_LIMIT) {
      throw new HttpException(
        'Too many attempts. Wait 15 minutes, then try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * A learner's login address is never mailed, so "Forgot password?" on apps/learner asks their
   * parents to set a new one. Anything that isn't a Student ID is ignored without saying so.
   */
  async requestPasswordHelp(identifier: string): Promise<void> {
    const studentNumber = normaliseStudentId(identifier);
    if (studentNumber) await this.repo.requestPasswordHelp(studentNumber);
  }
}

function firstName(fullName: string): string {
  return fullName.split(' ')[0] ?? fullName;
}

function toDto(row: LearnerLoginRow): LearnerLoginDto {
  return {
    learnerId: row.learnerId,
    fullName: row.fullName,
    studentNumber: row.studentNumber ?? undefined,
    status: row.status,
    loginEnabledByDefault: row.loginEnabledByDefault,
    lastSignInAt: row.lastSignInAt ?? undefined,
  };
}
