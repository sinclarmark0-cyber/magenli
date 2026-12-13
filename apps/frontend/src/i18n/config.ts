import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

// Import English translations
import enCommon from '../locales/en/common.json';
import enNavigation from '../locales/en/navigation.json';
import enDashboard from '../locales/en/dashboard.json';
import enSettings from '../locales/en/settings.json';
import enAuth from '../locales/en/auth.json';
import enMessages from '../locales/en/messages.json';
import enDetections from '../locales/en/detections.json';
import enWhatsapp from '../locales/en/whatsapp.json';
import enAnalytics from '../locales/en/analytics.json';
import enPrivacy from '../locales/en/privacy.json';
import enAccounts from '../locales/en/accounts.json';
import enChatInsights from '../locales/en/chatInsights.json';
import enBehavioralAlerts from '../locales/en/behavioralAlerts.json';
import enTimeline from '../locales/en/timeline.json';
import enBudget from '../locales/en/budget.json';
// Import Hebrew translations
import heCommon from '../locales/he/common.json';
import heNavigation from '../locales/he/navigation.json';
import heDashboard from '../locales/he/dashboard.json';
import heSettings from '../locales/he/settings.json';
import heAuth from '../locales/he/auth.json';
import heMessages from '../locales/he/messages.json';
import heDetections from '../locales/he/detections.json';
import heWhatsapp from '../locales/he/whatsapp.json';
import heAnalytics from '../locales/he/analytics.json';
import hePrivacy from '../locales/he/privacy.json';
import heAccounts from '../locales/he/accounts.json';
import heChatInsights from '../locales/he/chatInsights.json';
import heBehavioralAlerts from '../locales/he/behavioralAlerts.json';
import heTimeline from '../locales/he/timeline.json';
import heBudget from '../locales/he/budget.json';
// Import Russian translations
import ruCommon from '../locales/ru/common.json';
import ruNavigation from '../locales/ru/navigation.json';
import ruDashboard from '../locales/ru/dashboard.json';
import ruSettings from '../locales/ru/settings.json';
import ruAuth from '../locales/ru/auth.json';
import ruMessages from '../locales/ru/messages.json';
import ruDetections from '../locales/ru/detections.json';
import ruWhatsapp from '../locales/ru/whatsapp.json';
import ruAnalytics from '../locales/ru/analytics.json';
import ruPrivacy from '../locales/ru/privacy.json';
import ruAccounts from '../locales/ru/accounts.json';
import ruChatInsights from '../locales/ru/chatInsights.json';
import ruBehavioralAlerts from '../locales/ru/behavioralAlerts.json';
import ruTimeline from '../locales/ru/timeline.json';
import ruBudget from '../locales/ru/budget.json';

const resources = {
  en: {
    common: enCommon,
    navigation: enNavigation,
    dashboard: enDashboard,
    settings: enSettings,
    auth: enAuth,
    messages: enMessages,
    detections: enDetections,
    whatsapp: enWhatsapp,
    analytics: enAnalytics,
    privacy: enPrivacy,
    accounts: enAccounts,
    chatInsights: enChatInsights,
    behavioralAlerts: enBehavioralAlerts,
    timeline: enTimeline,
    budget: enBudget,
  },
  he: {
    common: heCommon,
    navigation: heNavigation,
    dashboard: heDashboard,
    settings: heSettings,
    auth: heAuth,
    messages: heMessages,
    detections: heDetections,
    whatsapp: heWhatsapp,
    analytics: heAnalytics,
    privacy: hePrivacy,
    accounts: heAccounts,
    chatInsights: heChatInsights,
    behavioralAlerts: heBehavioralAlerts,
    timeline: heTimeline,
    budget: heBudget,
  },
  ru: {
    common: ruCommon,
    navigation: ruNavigation,
    dashboard: ruDashboard,
    settings: ruSettings,
    auth: ruAuth,
    messages: ruMessages,
    detections: ruDetections,
    whatsapp: ruWhatsapp,
    analytics: ruAnalytics,
    privacy: ruPrivacy,
    accounts: ruAccounts,
    chatInsights: ruChatInsights,
    behavioralAlerts: ruBehavioralAlerts,
    timeline: ruTimeline,
    budget: ruBudget,
  },
};

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: 'en',
    defaultNS: 'common',
    ns: [
      'common',
      'navigation',
      'dashboard',
      'settings',
      'auth',
      'messages',
      'detections',
      'whatsapp',
      'analytics',
      'privacy',
      'accounts',
      'chatInsights',
      'behavioralAlerts',
      'timeline',
      'usage',
      'budget',
    ],

    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
      lookupLocalStorage: 'i18nextLng',
    },

    interpolation: {
      escapeValue: false, // React already escapes values
    },
  });

export default i18n;
