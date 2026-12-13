import { IsOptional, IsString } from 'class-validator';

export class GenerateInsightsDto {
  @IsOptional()
  @IsString()
  chatId?: string;
}
