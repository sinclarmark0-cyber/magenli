import { normalizeHebrewText, isMatch } from './hebrew-text-utils';

describe('HebrewTextUtils', () => {
  describe('normalizeHebrewText', () => {
    it('should normalize final Hebrew letters to regular forms', () => {
      expect(normalizeHebrewText('כ')).toBe('כ');
      expect(normalizeHebrewText('ך')).toBe('כ');
      expect(normalizeHebrewText('מ')).toBe('מ');
      expect(normalizeHebrewText('ם')).toBe('מ');
      expect(normalizeHebrewText('נ')).toBe('נ');
      expect(normalizeHebrewText('ן')).toBe('נ');
      expect(normalizeHebrewText('פ')).toBe('פ');
      expect(normalizeHebrewText('ף')).toBe('פ');
      expect(normalizeHebrewText('צ')).toBe('צ');
      expect(normalizeHebrewText('ץ')).toBe('צ');
    });

    it('should handle multiple final letters in same string', () => {
      expect(normalizeHebrewText('כםן')).toBe('כמנ');
      expect(normalizeHebrewText('ךףץ')).toBe('כפצ');
    });

    it('should handle mixed final and regular letters', () => {
      expect(normalizeHebrewText('דודי')).toBe('דודי');
      expect(normalizeHebrewText('דוד')).toBe('דוד');
      expect(normalizeHebrewText('שלום')).toBe('שלומ'); // Final mem normalized to regular mem
      expect(normalizeHebrewText('סלום')).toBe('סלומ'); // Final mem normalized to regular mem
    });

    it('should convert Latin scripts to lowercase', () => {
      expect(normalizeHebrewText('John')).toBe('john');
      expect(normalizeHebrewText('JOHN DOE')).toBe('john doe');
      expect(normalizeHebrewText('TeSt')).toBe('test');
    });

    it('should trim and collapse multiple spaces', () => {
      expect(normalizeHebrewText('  דוד  ')).toBe('דוד');
      expect(normalizeHebrewText('john   doe')).toBe('john doe');
      expect(normalizeHebrewText('  test  string  ')).toBe('test string');
    });

    it('should handle empty strings', () => {
      expect(normalizeHebrewText('')).toBe('');
      expect(normalizeHebrewText('   ')).toBe('');
    });

    it('should handle mixed Hebrew and Latin scripts', () => {
      expect(normalizeHebrewText('David דוד')).toBe('david דוד');
      expect(normalizeHebrewText('ג\'ון Doe')).toBe('ג\'ונ doe'); // Final nun normalized to regular nun
    });
  });

  describe('isMatch', () => {
    describe('Hebrew partial matching', () => {
      it('should match when search text is contained in target', () => {
        expect(isMatch('דוד', 'דודי')).toBe(true);
        expect(isMatch('דוד', 'דוד כהן')).toBe(true);
        expect(isMatch('דודי', 'דודי')).toBe(true);
        expect(isMatch('כהן', 'דוד כהן')).toBe(true);
      });

      it('should match with final letter normalization', () => {
        expect(isMatch('כ', 'ך')).toBe(false); // Less than 3 chars
        expect(isMatch('כהן', 'כהן')).toBe(true);
        expect(isMatch('כהן', 'ךהן')).toBe(true);
        expect(isMatch('מיש', 'מישל')).toBe(true);
        expect(isMatch('מיש', 'םישל')).toBe(true);
        expect(isMatch('נתנ', 'נתניהו')).toBe(true);
        expect(isMatch('נתנ', 'ןתניהו')).toBe(true);
        expect(isMatch('פינ', 'פינס')).toBe(true);
        expect(isMatch('פינ', 'ףינס')).toBe(true);
        expect(isMatch('צדו', 'צדוק')).toBe(true);
        expect(isMatch('צדו', 'ץדוק')).toBe(true);
      });

      it('should not match when normalized search is less than 3 characters', () => {
        expect(isMatch('ד', 'דוד')).toBe(false);
        expect(isMatch('דו', 'דודי')).toBe(false);
        expect(isMatch('א', 'אברהם')).toBe(false);
        expect(isMatch('בי', 'ביבי')).toBe(false);
      });

      it('should handle multiple final letters in search pattern', () => {
        expect(isMatch('כמנ', 'כמנחום')).toBe(true);
        expect(isMatch('ךםן', 'כמנחום')).toBe(true);
        expect(isMatch('כמנ', 'ךםן')).toBe(true);
      });

      it('should not match when search is not contained in target', () => {
        expect(isMatch('דודי', 'דוד')).toBe(false);
        expect(isMatch('ישראל', 'ארצות הברית')).toBe(false);
        expect(isMatch('ירושלים', 'תל אביב')).toBe(false);
      });

      it('should match with spaces in both strings', () => {
        expect(isMatch('דוד כהן', 'דוד כהן')).toBe(true);
        expect(isMatch('דוד', 'דוד כהן')).toBe(true);
        expect(isMatch('כהן', 'דוד כהן')).toBe(true);
      });
    });

    describe('Latin script partial matching', () => {
      it('should match when search text is contained in target', () => {
        expect(isMatch('John', 'John Doe')).toBe(true);
        expect(isMatch('John', 'Johnny')).toBe(true);
        expect(isMatch('Smith', 'John Smith')).toBe(true);
      });

      it('should be case-insensitive', () => {
        expect(isMatch('john', 'John Doe')).toBe(true);
        expect(isMatch('JOHN', 'john doe')).toBe(true);
        expect(isMatch('John', 'JOHN DOE')).toBe(true);
        expect(isMatch('sMiTh', 'John Smith')).toBe(true);
      });

      it('should not match when normalized search is less than 3 characters', () => {
        expect(isMatch('Jo', 'John Doe')).toBe(false);
        expect(isMatch('Sm', 'Smith')).toBe(false);
        expect(isMatch('A', 'Alice')).toBe(false);
        expect(isMatch('Al', 'Alice')).toBe(false);
      });

      it('should handle spaces', () => {
        expect(isMatch('John Doe', 'John Doe')).toBe(true);
        expect(isMatch('John', 'John Doe')).toBe(true);
        expect(isMatch('Doe', 'John Doe')).toBe(true);
      });
    });

    describe('Edge cases', () => {
      it('should return false for empty search text', () => {
        expect(isMatch('', 'John Doe')).toBe(false);
        expect(isMatch('', 'דודי')).toBe(false);
      });

      it('should return false for empty target text', () => {
        expect(isMatch('John', '')).toBe(false);
        expect(isMatch('דוד', '')).toBe(false);
      });

      it('should return false when both strings are empty', () => {
        expect(isMatch('', '')).toBe(false);
      });

      it('should return false when both strings are whitespace only', () => {
        expect(isMatch('   ', '   ')).toBe(false);
      });

      it('should handle Unicode normalization', () => {
        // Test with combining characters if they exist
        const normalizedSearch = normalizeHebrewText('קוֹ');
        const normalizedTarget = normalizeHebrewText('קוֹ');
        expect(isMatch(normalizedSearch, normalizedTarget)).toBe(true);
      });

      it('should handle special characters', () => {
        expect(isMatch('O\'Brien', 'John O\'Brien')).toBe(true);
        expect(isMatch('ג\'ון', 'ג\'ון דו')).toBe(true);
      });

      it('should match exact same strings', () => {
        expect(isMatch('John', 'John')).toBe(true);
        expect(isMatch('דוד', 'דוד')).toBe(true);
        expect(isMatch('John Doe', 'John Doe')).toBe(true);
      });
    });

    describe('Minimum 3 character requirement', () => {
      it('should enforce minimum 3 characters for Hebrew', () => {
        expect(isMatch('א', 'אברהם')).toBe(false);
        expect(isMatch('אב', 'אברהם')).toBe(false);
        expect(isMatch('אבר', 'אברהם')).toBe(true);
        expect(isMatch('דו', 'דודי')).toBe(false);
        expect(isMatch('דוד', 'דודי')).toBe(true);
      });

      it('should enforce minimum 3 characters for Latin', () => {
        expect(isMatch('J', 'John')).toBe(false);
        expect(isMatch('Jo', 'John')).toBe(false);
        expect(isMatch('Joh', 'John')).toBe(true);
        expect(isMatch('Da', 'David')).toBe(false);
        expect(isMatch('Dav', 'David')).toBe(true);
      });

      it('should not count whitespace towards minimum', () => {
        expect(isMatch('  a', 'abc')).toBe(false);
        expect(isMatch(' ab', 'abc')).toBe(false);
        expect(isMatch('  a b ', 'a b c')).toBe(false);
        expect(isMatch(' a b c ', 'a b c')).toBe(true);
      });
    });
  });
});
