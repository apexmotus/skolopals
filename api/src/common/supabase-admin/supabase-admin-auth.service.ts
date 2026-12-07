import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EnvConfig } from '../../config/env.schema.js';
import { BusinessRuleException } from '../exceptions/business-rule.exception.js';
import { SUPABASE_ADMIN_CLIENT } from './supabase-admin.constants.js';

export type InvitableRole = 'parent' | 'learner' | 'tutor' | 'admin';

export interface InviteUserParams {
  email: string;
  firstName: string;
  lastName: string;
  role: InvitableRole;
}

@Injectable()
export class SupabaseAdminAuthService {
  constructor(
    @Inject(SUPABASE_ADMIN_CLIENT) private readonly client: SupabaseClient,
    private readonly config: ConfigService<EnvConfig, true>,
  ) {}

  async inviteUserByEmail(
    params: InviteUserParams,
  ): Promise<{ userId: string }> {
    const email = params.email.trim().toLowerCase();
    const firstName = params.firstName.trim();
    const lastName = params.lastName.trim();
    const fullName = `${firstName} ${lastName}`.trim();

    const baseSiteUrl = (
      params.role === 'admin'
        ? this.config.getOrThrow('ADMIN_SITE_URL', { infer: true })
        : this.config.getOrThrow('CLIENT_SITE_URL', { infer: true })
    ).replace(/\/+$/, '');

    const redirectTo = `${baseSiteUrl}/auth/confirm?next=/complete-registration`;

    const { data, error } = await this.client.auth.admin.inviteUserByEmail(
      email,
      {
        data: {
          first_name: firstName,
          last_name: lastName,
          full_name: fullName,
          invited_role: params.role,
        },
        redirectTo,
      },
    );

    if (error) {
      const message = error.message || 'Could not send invitation email.';
      if (/already|registered|exists/i.test(message)) {
        throw new ConflictException(
          `An account already exists for ${email}.`,
        );
      }
      throw new BusinessRuleException('USER_INVITE_FAILED', message);
    }

    return { userId: data.user.id };
  }

  /**
   * A learner's login: a synthetic, never-mailed address and the password the parent chose.
   * `app_metadata.learner_id` (settable only with the service role) is what makes
   * `private.handle_new_user` create a learner, not a parent, and link it in the same transaction;
   * it refuses a learner without a Student ID or with a login already.
   */
  async createLearnerUser(params: {
    email: string;
    password: string;
    learnerId: string;
  }): Promise<{ userId: string }> {
    const { data, error } = await this.client.auth.admin.createUser({
      email: params.email,
      password: params.password,
      email_confirm: true,
      app_metadata: { learner_id: params.learnerId },
    });
    if (error) {
      throw new BusinessRuleException(
        'LEARNER_LOGIN_FAILED',
        /already|registered|exists/i.test(error.message)
          ? 'This learner already has a login.'
          : 'Could not create the login. Please try again.',
      );
    }
    return { userId: data.user.id };
  }

  /** A new password, and the account switched back on if it was off. */
  async setPassword(userId: string, password: string): Promise<void> {
    const { error } = await this.client.auth.admin.updateUserById(userId, {
      password,
      ban_duration: 'none',
    });
    if (error) {
      throw new BusinessRuleException(
        'USER_UPDATE_FAILED',
        error.message || 'Could not change the password.',
      );
    }
  }

  /** Deactivation is an auth ban: sign-in and token refresh stop working, data is untouched. */
  async setUserActive(userId: string, active: boolean): Promise<void> {
    const { error } = await this.client.auth.admin.updateUserById(userId, {
      ban_duration: active ? 'none' : '876000h',
    });
    if (error) {
      throw new BusinessRuleException(
        'USER_UPDATE_FAILED',
        error.message || 'Could not update the account.',
      );
    }
  }
}
