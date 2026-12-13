import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import i18n from '../i18n/config';

export type Language = 'en' | 'he' | 'ru';
export type Direction = 'ltr' | 'rtl';

interface LanguageState {
  language: Language;
  direction: Direction;
  setLanguage: (lang: Language) => void;
  initializeFromI18n: () => void;
}

const RTL_LANGUAGES: Language[] = ['he'];

const getDirection = (lang: Language): Direction =>
  RTL_LANGUAGES.includes(lang) ? 'rtl' : 'ltr';

export const useLanguageStore = create<LanguageState>()(
  persist(
    (set) => ({
      language: 'en',
      direction: 'ltr',

      setLanguage: (lang: Language) => {
        const direction = getDirection(lang);
        i18n.changeLanguage(lang);
        document.documentElement.dir = direction;
        document.documentElement.lang = lang;
        set({ language: lang, direction });
      },

      initializeFromI18n: () => {
        // Sync state with i18n's detected/stored language
        const detectedLang = (i18n.language?.split('-')[0] || 'en') as Language;
        const lang: Language = ['en', 'he', 'ru'].includes(detectedLang) ? detectedLang : 'en';
        const direction = getDirection(lang);
        document.documentElement.dir = direction;
        document.documentElement.lang = lang;
        set({ language: lang, direction });
      },
    }),
    {
      name: 'language-storage',
      onRehydrateStorage: () => (state) => {
        if (state) {
          // Sync i18n and document direction on rehydration
          i18n.changeLanguage(state.language);
          document.documentElement.dir = state.direction;
          document.documentElement.lang = state.language;
        }
      },
    }
  )
);
