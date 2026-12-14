import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class LearnerLoginDto {
  @ApiProperty() learnerId!: string;
  @ApiProperty() fullName!: string;
  @ApiPropertyOptional({ description: 'SK26-0042. Absent until the learner is registered (paid and verified).' })
  studentNumber?: string;
  @ApiProperty({ enum: ['none', 'active', 'disabled'] }) status!: 'none' | 'active' | 'disabled';
  @ApiProperty({ description: 'D10: on by default from Grade 4.' }) loginEnabledByDefault!: boolean;
  @ApiPropertyOptional() lastSignInAt?: string;
}

export class SetLearnerPasswordDto {
  @ApiProperty({ minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;
}

export class SignInAttemptDto {
  @ApiProperty({ description: 'The Student ID or email typed on the learner sign-in form.' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  identifier!: string;
}

export class PasswordHelpDto {
  @ApiProperty({ description: 'The Student ID typed on the learner "Forgot password?" form.' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  identifier!: string;
}
