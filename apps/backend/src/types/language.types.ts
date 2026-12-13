export type Language = 'en' | 'he' | 'ru';

export interface UserWithLanguage {
  language?: Language;
  [key: string]: any;
}
