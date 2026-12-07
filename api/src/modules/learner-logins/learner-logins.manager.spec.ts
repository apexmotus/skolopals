import { HttpException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { BusinessRuleException } from '../../common/exceptions/business-rule.exception.js';
import type { SupabaseAdminAuthService } from '../../common/supabase-admin/supabase-admin-auth.service.js';
import type { StoredProcRunner } from '../../database/stored-proc.runner.js';
import { LearnerLoginsManager, SIGN_IN_LIMIT } from './learner-logins.manager.js';
import { type LearnerLoginRow, LearnerLoginsRepository } from './learner-logins.repository.js';
import { learnerLoginEmail, normaliseStudentId } from './student-id.js';

const LEARNER = '11111111-0000-0000-0000-000000000001';

function row(overrides: Partial<LearnerLoginRow> = {}): LearnerLoginRow {
  return {
    learnerId: LEARNER,
    fullName: 'Thabo Mokoena',
    studentNumber: 'SK26-0042',
    profileId: null,
    loginEnabledByDefault: true,
    status: 'none',
    lastSignInAt: null,
    ...overrides,
  };
}

function makeSut(rows: LearnerLoginRow[]) {
  const get = vi.fn();
  for (const r of rows) get.mockResolvedValueOnce(r);
  const repo = { get } as unknown as LearnerLoginsRepository;
  const adminAuth = {
    createLearnerUser: vi.fn().mockResolvedValue({ userId: 'u1' }),
    setPassword: vi.fn().mockResolvedValue(undefined),
    setUserActive: vi.fn().mockResolvedValue(undefined),
  };
  const counts = new Map<string, number>();
  const redis = {
    incr: vi.fn((key: string) => {
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return Promise.resolve(n);
    }),
    pexpire: vi.fn().mockResolvedValue(1),
  };
  const manager = new LearnerLoginsManager(
    repo,
    adminAuth as unknown as SupabaseAdminAuthService,
    redis as unknown as Redis,
  );
  return { manager, repo, adminAuth, redis };
}

describe('student-id', () => {
  it.each([
    ['SK26-0042', 'SK26-0042'],
    ['sk260042', 'SK26-0042'],
    [' sk26 0042 ', 'SK26-0042'],
    ['SK-26-0042', 'SK26-0042'],
  ])('normalises %j', (input, expected) => {
    expect(normaliseStudentId(input)).toBe(expected);
  });

  it.each(['thabo@example.com', 'SK26-42', 'SK2026-0042', ''])('rejects %j', (input) => {
    expect(normaliseStudentId(input)).toBeNull();
  });

  it('maps a Student ID to the never-mailed login address', () => {
    expect(learnerLoginEmail('SK26-0042')).toBe('sk26-0042@id.skolopalsedu.co.za');
  });
});

describe('LearnerLoginsRepository', () => {
  it('reads through private.learner_login, which checks the caller', async () => {
    const queryOne = vi.fn().mockResolvedValue({ learner_login: row() });
    const repo = new LearnerLoginsRepository({ queryOne } as unknown as StoredProcRunner);
    await repo.get(LEARNER);
    expect(queryOne).toHaveBeenCalledWith('private.learner_login', [{ name: 'p_learner_id', value: LEARNER }]);
  });
});

describe('LearnerLoginsManager.setPassword', () => {
  it('creates the login the first time, under the synthetic address', async () => {
    const { manager, adminAuth } = makeSut([row(), row({ profileId: 'u1', status: 'active' })]);
    const result = await manager.setPassword(LEARNER, 'correct horse');
    expect(adminAuth.createLearnerUser).toHaveBeenCalledWith({
      email: 'sk26-0042@id.skolopalsedu.co.za',
      password: 'correct horse',
      learnerId: LEARNER,
    });
    expect(adminAuth.setPassword).not.toHaveBeenCalled();
    expect(result.status).toBe('active');
  });

  it('resets the password (and switches it back on) once a login exists', async () => {
    const { manager, adminAuth } = makeSut([
      row({ profileId: 'u1', status: 'disabled' }),
      row({ profileId: 'u1', status: 'active' }),
    ]);
    await manager.setPassword(LEARNER, 'correct horse');
    expect(adminAuth.setPassword).toHaveBeenCalledWith('u1', 'correct horse');
    expect(adminAuth.createLearnerUser).not.toHaveBeenCalled();
  });

  it('refuses before the learner has a Student ID', async () => {
    const { manager, adminAuth } = makeSut([row({ studentNumber: null })]);
    await expect(manager.setPassword(LEARNER, 'correct horse')).rejects.toBeInstanceOf(BusinessRuleException);
    expect(adminAuth.createLearnerUser).not.toHaveBeenCalled();
  });

  it('never reaches Supabase when the caller may not see the learner', async () => {
    const { manager, repo, adminAuth } = makeSut([]);
    vi.mocked(repo.get).mockRejectedValueOnce(new Error('Learner not found'));
    await expect(manager.setPassword(LEARNER, 'correct horse')).rejects.toThrow('Learner not found');
    expect(adminAuth.createLearnerUser).not.toHaveBeenCalled();
    expect(adminAuth.setPassword).not.toHaveBeenCalled();
  });
});

describe('LearnerLoginsManager.disable', () => {
  it('bans an active login', async () => {
    const { manager, adminAuth } = makeSut([
      row({ profileId: 'u1', status: 'active' }),
      row({ profileId: 'u1', status: 'disabled' }),
    ]);
    const result = await manager.disable(LEARNER);
    expect(adminAuth.setUserActive).toHaveBeenCalledWith('u1', false);
    expect(result.status).toBe('disabled');
  });

  it('does nothing when there is no login', async () => {
    const { manager, adminAuth } = makeSut([row(), row()]);
    await manager.disable(LEARNER);
    expect(adminAuth.setUserActive).not.toHaveBeenCalled();
  });
});

describe('LearnerLoginsManager.recordSignInAttempt', () => {
  it(`allows ${SIGN_IN_LIMIT} attempts per Student ID, however it is typed, then refuses`, async () => {
    const { manager, redis } = makeSut([]);
    for (let i = 0; i < SIGN_IN_LIMIT; i++) {
      await manager.recordSignInAttempt(i % 2 ? 'sk260042' : 'SK26-0042');
    }
    await expect(manager.recordSignInAttempt('SK26-0042')).rejects.toBeInstanceOf(HttpException);
    expect(redis.pexpire).toHaveBeenCalledTimes(1);
    // Another learner is unaffected.
    await expect(manager.recordSignInAttempt('SK26-0043')).resolves.toBeUndefined();
  });
});
