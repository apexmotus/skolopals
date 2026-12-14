import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { LearnerLoginDto, PasswordHelpDto, SetLearnerPasswordDto, SignInAttemptDto } from './dto/learner-login.dto.js';
import { LearnerLoginsManager } from './learner-logins.manager.js';

@ApiTags('learner-logins')
@Controller()
export class LearnerLoginsController {
  constructor(private readonly manager: LearnerLoginsManager) {}

  @Get('learners/:id/login')
  @Roles('parent', 'admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: "A learner's Student ID and login status (their guardians and admins)" })
  @ApiOkResponse({ type: LearnerLoginDto })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<LearnerLoginDto> {
    return this.manager.get(id);
  }

  @Put('learners/:id/login')
  @Roles('parent', 'admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: "Set the learner's password: creates the login, or resets it and switches it back on" })
  @ApiOkResponse({ type: LearnerLoginDto })
  setPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetLearnerPasswordDto,
  ): Promise<LearnerLoginDto> {
    return this.manager.setPassword(id, dto.password);
  }

  @Delete('learners/:id/login')
  @Roles('parent', 'admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: "Switch the learner's login off (the Student ID stays)" })
  @ApiOkResponse({ type: LearnerLoginDto })
  disable(@Param('id', ParseUUIDPipe) id: string): Promise<LearnerLoginDto> {
    return this.manager.disable(id);
  }

  @Post('learner-sign-in/attempts')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  // No per-IP @Throttle: apps/learner calls this from its server, so every learner shares one IP.
  @ApiOperation({ summary: 'Count a learner sign-in attempt; 429 after 5 in 15 minutes for one Student ID (apps/learner)' })
  @ApiNoContentResponse()
  async recordSignInAttempt(@Body() dto: SignInAttemptDto): Promise<void> {
    await this.manager.recordSignInAttempt(dto.identifier);
  }

  @Post('learner-sign-in/password-help')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: "A learner forgot their password: tell their parents, in-app and by email (apps/learner). Same answer for any ID",
  })
  @ApiNoContentResponse()
  async requestPasswordHelp(@Body() dto: PasswordHelpDto): Promise<void> {
    await this.manager.requestPasswordHelp(dto.identifier);
  }
}
