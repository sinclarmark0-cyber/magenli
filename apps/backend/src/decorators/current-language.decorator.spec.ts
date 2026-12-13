import { CurrentLanguage } from './current-language.decorator';
import { Language } from '../types/language.types';

describe('CurrentLanguage Decorator', () => {
  it('should be exported as a function', () => {
    expect(typeof CurrentLanguage).toBe('function');
  });

  it('should be callable as a decorator', () => {
    const decorator = CurrentLanguage();
    expect(typeof decorator).toBe('function');
  });
});
