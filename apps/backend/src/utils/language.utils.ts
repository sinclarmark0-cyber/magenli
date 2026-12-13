import { Language } from '../types/language.types';

export function parseLanguage(acceptLanguageHeader: string | undefined): Language {
  if (!acceptLanguageHeader) {
    return 'en';
  }

  const lowerHeader = acceptLanguageHeader.toLowerCase();

  if (lowerHeader.startsWith('he')) {
    return 'he';
  }

  if (lowerHeader.startsWith('ru')) {
    return 'ru';
  }

  if (lowerHeader.startsWith('en')) {
    return 'en';
  }

  return 'en';
}
