import { IsIn, IsString } from 'class-validator';
import { Feedback } from '../../../shared/prisma-types';

export class UpdateDetectionFeedbackDto {
  @IsString()
  @IsIn([Feedback.CORRECT, Feedback.FALSE_POSITIVE])
  feedback!: 'CORRECT' | 'FALSE_POSITIVE';
}
