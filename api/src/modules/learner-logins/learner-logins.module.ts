import { Module } from '@nestjs/common';
import { SupabaseAdminModule } from '../../common/supabase-admin/supabase-admin.module.js';
import { LearnerLoginsController } from './learner-logins.controller.js';
import { LearnerLoginsManager } from './learner-logins.manager.js';
import { LearnerLoginsRepository } from './learner-logins.repository.js';

@Module({
  imports: [SupabaseAdminModule],
  controllers: [LearnerLoginsController],
  providers: [LearnerLoginsManager, LearnerLoginsRepository],
})
export class LearnerLoginsModule {}
