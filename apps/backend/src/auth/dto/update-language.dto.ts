import { IsIn } from 'class-validator';

export class UpdateLanguageDto {
  @IsIn(['en', 'he', 'ru'])
  language: string;
}
