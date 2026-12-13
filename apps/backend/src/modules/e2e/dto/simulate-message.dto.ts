import {
  IsString,
  IsOptional,
  IsNotEmpty,
  IsIn,
  IsNumber,
  ValidateNested,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

const SUPPORTED_MESSAGE_TYPES = ['text', 'image', 'audio', 'video', 'ptt'] as const;
export type SimulateMessageType = (typeof SUPPORTED_MESSAGE_TYPES)[number];

export class SimulateMessageMediaDto {
  @IsString()
  @IsNotEmpty()
  data: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  mimetype: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  filename?: string;
}

export class SimulateMessageDto {
  @IsString()
  @IsNotEmpty()
  accountId: string;

  @IsString()
  @IsNotEmpty()
  @IsIn(SUPPORTED_MESSAGE_TYPES)
  type: SimulateMessageType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  from: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  body?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  pushName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  participant?: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  timestamp?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => SimulateMessageMediaDto)
  media?: SimulateMessageMediaDto;
}
