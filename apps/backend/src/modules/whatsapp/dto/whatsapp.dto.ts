import { IsString, IsOptional, IsNotEmpty, MaxLength, IsNumber } from 'class-validator';

export class SendMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  chatId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  content: string;

  @IsOptional()
  @IsString()
  accountId?: string;
}
