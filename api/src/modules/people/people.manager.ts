import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { BusinessRuleException } from '../../common/exceptions/business-rule.exception.js';
import { SupabaseAdminAuthService } from '../../common/supabase-admin/supabase-admin-auth.service.js';
import { PagedResult } from '../../common/types/paged-result.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import type {
  AddCollectorDto,
  AuthorisedCollectorDto,
} from './dto/authorised-collector.dto.js';
import type {
  AddEmergencyContactDto,
  EmergencyContactDto,
} from './dto/emergency-contact.dto.js';
import type {
  AddGuardianDto,
  LearnerGuardianDto,
  SetContactFlagsDto,
} from './dto/learner-guardian.dto.js';
import type {
  CreateLearnerDto,
  LearnerDto,
  ListLearnersQueryDto,
  UpdateLearnerDto,
} from './dto/learner.dto.js';
import type {
  MedicalNotesDto,
  UpsertMedicalNotesDto,
} from './dto/medical-notes.dto.js';
import type { MyProfileDto, UpdateMyProfileDto } from './dto/profile.dto.js';
import type {
  CreateUserDto,
  ListUsersQueryDto,
  UpdateUserDto,
  UserSummaryDto,
} from './dto/user.dto.js';
import { PeopleMapper } from './people.mapper.js';
import { PeopleRepository } from './people.repository.js';

@Injectable()
export class PeopleManager {
  constructor(
    private readonly repo: PeopleRepository,
    @Optional() private readonly supabaseAdminAuth?: SupabaseAdminAuthService,
  ) {}

  async getMyProfile(actor: AuthUser): Promise<MyProfileDto> {
    const row = await this.repo.getProfileById(actor.id);
    if (!row) throw new NotFoundException('Profile not found.');
    const email =
      typeof actor.claims.email === 'string' ? actor.claims.email : '';
    return PeopleMapper.profileToMyProfileDto(row, email, actor.roles);
  }

  async updateMyProfile(
    actor: AuthUser,
    dto: UpdateMyProfileDto,
  ): Promise<MyProfileDto> {
    const row = await this.repo.updateProfile(actor.id, dto);
    const email =
      typeof actor.claims.email === 'string' ? actor.claims.email : '';
    return PeopleMapper.profileToMyProfileDto(row, email, actor.roles);
  }

  async listUsers(
    query: ListUsersQueryDto,
  ): Promise<PagedResult<UserSummaryDto>> {
    const { rows, totalCount } = await this.repo.listUsersForAdmin({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
    });
    return new PagedResult(
      rows.map((row) => PeopleMapper.adminUserToDto(row)),
      query.page,
      query.pageSize,
      totalCount,
    );
  }

  async inviteUser(
    actor: AuthUser,
    dto: CreateUserDto,
  ): Promise<UserSummaryDto> {
    const isAdmin =
      actor.roles.includes('admin') || actor.roles.includes('superadmin');
    if (!isAdmin) {
      throw new ForbiddenException('Administrators only.');
    }

    if ((dto.role as string) === 'superadmin') {
      throw new ForbiddenException('Super admin role cannot be assigned.');
    }

    if (dto.role === 'admin' && !actor.roles.includes('superadmin')) {
      throw new ForbiddenException('Only super admins can create admin users.');
    }

    if (dto.role === 'learner') {
      throw new BusinessRuleException(
        'LEARNER_LOGIN_FROM_STUDENT_ID',
        "A learner's login is set up by their parent from the learner's Student ID, not here.",
      );
    }

    if (!this.supabaseAdminAuth) {
      throw new Error('SupabaseAdminAuthService is not configured.');
    }

    const firstName = dto.firstName.trim();
    const lastName = dto.lastName.trim();
    const email = dto.email.trim().toLowerCase();

    const { userId } = await this.supabaseAdminAuth.inviteUserByEmail({
      email,
      firstName,
      lastName,
      role: dto.role,
    });

    const row = await this.repo.configureInvitedUser({
      userId,
      firstName,
      lastName,
      role: dto.role,
    });

    return PeopleMapper.adminUserToDto(row);
  }

  async updateUser(
    actor: AuthUser,
    userId: string,
    dto: UpdateUserDto,
  ): Promise<UserSummaryDto> {
    const target = await this.requireManageableUser(actor, userId);

    if (dto.roles.includes('admin') && !actor.roles.includes('superadmin')) {
      throw new ForbiddenException('Only super admins can grant the admin role.');
    }
    // The learner role belongs to a learner's own login (PUT /learners/:id/login), linked to that
    // learner; it is never granted to, or taken from, an account here.
    if (dto.roles.includes('learner') !== target.roles.includes('learner')) {
      throw new BusinessRuleException(
        'LEARNER_ROLE_FIXED',
        "The learner role can't be added or removed here. A learner's login is managed by their parent.",
      );
    }
    const row = await this.repo.updateUserForAdmin({
      userId,
      firstName: dto.firstName.trim(),
      lastName: dto.lastName.trim(),
      roles: dto.roles,
    });
    return PeopleMapper.adminUserToDto(row);
  }

  async setUserActive(
    actor: AuthUser,
    userId: string,
    active: boolean,
  ): Promise<UserSummaryDto> {
    if (!active && userId === actor.id) {
      throw new BusinessRuleException(
        'CANNOT_DEACTIVATE_SELF',
        'You cannot deactivate your own account.',
      );
    }
    const target = await this.requireManageableUser(actor, userId);
    if (!active && target.roles.includes('superadmin')) {
      throw new BusinessRuleException(
        'CANNOT_DEACTIVATE_SUPERADMIN',
        'A super admin account cannot be deactivated.',
      );
    }
    if (!this.supabaseAdminAuth) {
      throw new Error('SupabaseAdminAuthService is not configured.');
    }

    await this.supabaseAdminAuth.setUserActive(userId, active);
    const row = await this.repo.getUserForAdmin(userId);
    if (!row) throw new NotFoundException('User not found.');
    return PeopleMapper.adminUserToDto(row);
  }

  /** Admins manage ordinary users; only super admins may touch admin / super admin accounts. */
  private async requireManageableUser(actor: AuthUser, userId: string) {
    const isSuper = actor.roles.includes('superadmin');
    if (!isSuper && !actor.roles.includes('admin')) {
      throw new ForbiddenException('Administrators only.');
    }
    const target = await this.repo.getUserForAdmin(userId);
    if (!target) throw new NotFoundException('User not found.');
    const targetIsAdmin =
      target.roles.includes('admin') || target.roles.includes('superadmin');
    if (targetIsAdmin && !isSuper) {
      throw new ForbiddenException(
        'Only super admins can manage admin accounts.',
      );
    }
    return target;
  }

  async getLearnerById(id: string): Promise<LearnerDto> {
    await this.requireCanView(id);
    const row = await this.repo.getLearnerById(id);
    if (!row) throw new NotFoundException('Learner not found.');
    return PeopleMapper.learnerToDto(row);
  }

  async listLearners(
    query: ListLearnersQueryDto,
  ): Promise<PagedResult<LearnerDto>> {
    const { rows, totalCount } = await this.repo.listLearners({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      gradeCode: query.gradeCode,
      status: query.status,
    });
    return new PagedResult(
      rows.map((row) => PeopleMapper.learnerToDto(row)),
      query.page,
      query.pageSize,
      totalCount,
    );
  }

  async createLearner(dto: CreateLearnerDto): Promise<LearnerDto> {
    const row = await this.repo.createLearner(dto);
    return PeopleMapper.learnerToDto(row);
  }

  async updateLearner(id: string, dto: UpdateLearnerDto): Promise<LearnerDto> {
    await this.requireCanViewPrivate(id);
    const current = await this.repo.getLearnerById(id);
    if (!current) throw new NotFoundException('Learner not found.');

    const status = dto.status ?? current.status;
    const leftOn =
      dto.leftOn ?? (status === current.status ? current.left_on : null);
    if ((status === 'left') !== (leftOn !== null)) {
      throw new BusinessRuleException(
        'LEARNER_STATUS_LEFT_ON_MISMATCH',
        'A learner\'s status is "left" exactly when leftOn is set — provide both together.',
      );
    }

    const row = await this.repo.updateLearner(id, {
      fullName: dto.fullName ?? current.full_name,
      gradeCode: dto.gradeCode ?? current.grade_code,
      schoolName: dto.schoolName ?? current.school_name,
      homeLanguageCode: dto.homeLanguageCode ?? current.home_language_code,
      status,
      leftOn,
    });
    if (!row) throw new NotFoundException('Learner not found.');
    return PeopleMapper.learnerToDto(row);
  }

  async listGuardians(learnerId: string): Promise<LearnerGuardianDto[]> {
    await this.requireCanView(learnerId);
    const rows = await this.repo.listGuardians(learnerId);
    return rows.map((row) => PeopleMapper.learnerGuardianToDto(row));
  }

  async addGuardian(
    learnerId: string,
    dto: AddGuardianDto,
  ): Promise<LearnerGuardianDto> {
    await this.requireCanViewPrivate(learnerId);
    const row = await this.repo.addGuardian(learnerId, dto);
    return PeopleMapper.learnerGuardianToDto(row);
  }

  async setContactFlags(
    learnerId: string,
    guardianId: string,
    dto: SetContactFlagsDto,
  ): Promise<LearnerGuardianDto> {
    await this.requireCanViewPrivate(learnerId);
    const row = await this.repo.setContactFlags(learnerId, guardianId, dto);
    if (!row) throw new NotFoundException('Guardian link not found.');
    return PeopleMapper.learnerGuardianToDto(row);
  }

  async listEmergencyContacts(
    learnerId: string,
  ): Promise<EmergencyContactDto[]> {
    await this.requireCanViewPrivate(learnerId);
    const rows = await this.repo.listEmergencyContacts(learnerId);
    return rows.map((row) => PeopleMapper.emergencyContactToDto(row));
  }

  async addEmergencyContact(
    learnerId: string,
    dto: AddEmergencyContactDto,
  ): Promise<EmergencyContactDto> {
    await this.requireCanViewPrivate(learnerId);
    const row = await this.repo.addEmergencyContact(learnerId, dto);
    return PeopleMapper.emergencyContactToDto(row);
  }

  async removeEmergencyContact(
    learnerId: string,
    contactId: string,
  ): Promise<void> {
    await this.requireCanViewPrivate(learnerId);
    const rowCount = await this.repo.removeEmergencyContact(
      learnerId,
      contactId,
    );
    if (rowCount === 0)
      throw new NotFoundException('Emergency contact not found.');
  }

  async listCollectors(learnerId: string): Promise<AuthorisedCollectorDto[]> {
    await this.requireCanViewPrivate(learnerId);
    const rows = await this.repo.listCollectors(learnerId);
    return rows.map((row) => PeopleMapper.collectorToDto(row));
  }

  async addCollector(
    learnerId: string,
    dto: AddCollectorDto,
  ): Promise<AuthorisedCollectorDto> {
    await this.requireCanViewPrivate(learnerId);
    const row = await this.repo.addCollector(learnerId, dto);
    return PeopleMapper.collectorToDto(row);
  }

  async removeCollector(learnerId: string, collectorId: string): Promise<void> {
    await this.requireCanViewPrivate(learnerId);
    const rowCount = await this.repo.removeCollector(learnerId, collectorId);
    if (rowCount === 0)
      throw new NotFoundException('Authorised collector not found.');
  }

  /** Never 404s on a missing row: no medical notes recorded yet is a valid, non-error state. */
  async getMedicalNotes(learnerId: string): Promise<MedicalNotesDto> {
    await this.requireCanViewPrivate(learnerId);
    const row = await this.repo.getMedicalNotes(learnerId);
    return row
      ? PeopleMapper.medicalNotesToDto(row)
      : PeopleMapper.emptyMedicalNotes(learnerId);
  }

  async upsertMedicalNotes(
    learnerId: string,
    actor: AuthUser,
    dto: UpsertMedicalNotesDto,
  ): Promise<MedicalNotesDto> {
    await this.requireCanViewPrivate(learnerId);
    const row = await this.repo.upsertMedicalNotes(learnerId, dto, actor.id);
    return PeopleMapper.medicalNotesToDto(row);
  }

  /** "Can view learner" (academic tier) — guardian, the learner, a teaching tutor, or admin. Never shortcut to a role check alone. */
  private async requireCanView(learnerId: string): Promise<void> {
    const allowed = await this.repo.canViewLearner(learnerId);
    if (!allowed) throw new NotFoundException('Learner not found.'); // 404, never 403 — see 03-endpoints-and-business-rules.md
  }

  /** "Can view learner — private" tier (billing/safeguarding) — guardian or admin ONLY. Tutors are excluded even if they teach the learner — the POPIA boundary. */
  private async requireCanViewPrivate(learnerId: string): Promise<void> {
    const allowed = await this.repo.canViewLearnerPrivate(learnerId);
    if (!allowed) throw new NotFoundException('Learner not found.');
  }
}
