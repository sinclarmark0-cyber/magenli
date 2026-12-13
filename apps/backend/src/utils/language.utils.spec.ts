import { parseLanguage } from './language.utils';
import { Language } from '../types/language.types';

describe('parseLanguage', () => {
  it('should return "en" for English Accept-Language header', () => {
    expect(parseLanguage('en-US,en;q=0.9')).toBe('en');
  });

  it('should return "he" for Hebrew Accept-Language header', () => {
    expect(parseLanguage('he-IL,he;q=0.9')).toBe('he');
  });

  it('should return "en" for simple "en" header', () => {
    expect(parseLanguage('en')).toBe('en');
  });

  it('should return "he" for simple "he" header', () => {
    expect(parseLanguage('he')).toBe('he');
  });

  it('should return "ru" for Russian Accept-Language header', () => {
    expect(parseLanguage('ru-RU,ru;q=0.9')).toBe('ru');
  });

  it('should return "ru" for simple "ru" header', () => {
    expect(parseLanguage('ru')).toBe('ru');
  });

  it('should return "en" as default when header is undefined', () => {
    expect(parseLanguage(undefined)).toBe('en');
  });

  it('should return "en" as default for unsupported language', () => {
    expect(parseLanguage('fr-FR,fr;q=0.9')).toBe('en');
  });

  it('should return "en" as default for empty string', () => {
    expect(parseLanguage('')).toBe('en');
  });

  it('should be case-insensitive for language codes', () => {
    expect(parseLanguage('HE')).toBe('he');
    expect(parseLanguage('EN')).toBe('en');
    expect(parseLanguage('En')).toBe('en');
    expect(parseLanguage('He')).toBe('he');
    expect(parseLanguage('RU')).toBe('ru');
    expect(parseLanguage('Ru')).toBe('ru');
  });

  it('should prioritize first language in Accept-Language list', () => {
    expect(parseLanguage('en-US,he-IL;q=0.9')).toBe('en');
    expect(parseLanguage('he-IL,en-US;q=0.9')).toBe('he');
  });

  it('should handle complex Accept-Language headers', () => {
    expect(parseLanguage('en-US,en;q=0.9,he;q=0.8')).toBe('en');
    expect(parseLanguage('he-IL,he;q=0.9,en;q=0.8')).toBe('he');
  });
});
