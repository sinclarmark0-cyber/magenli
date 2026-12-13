import { HarmCategory } from '../shared/prisma-types';

export type AlertLanguage = 'en' | 'he' | 'ru';

export interface AlertStrings {
  header: string;
  category: string;
  severity: string;
  sender: string;
  chat: string;
  time: string;
  type: string;
  preview: string;
  aiAnalysis: string;
  detectionId: string;
  account: string;
  messageId: string;
  confidence: string;
  severityCritical: string;
  severityHigh: string;
  severityMedium: string;
  severityLow: string;
  emailSubjectPrefix: string;
  emailMessagePreviewHeading: string;
  emailAiAnalysisHeading: string;
  emailFooterAutomated: string;
  emailFooterReason: string;
  categories: Record<HarmCategory, string>;
}

const en: AlertStrings = {
  header: 'HARMFUL CONTENT DETECTED',
  category: 'Category',
  severity: 'Severity',
  sender: 'Sender',
  chat: 'Chat',
  time: 'Time',
  type: 'Type',
  preview: 'Preview',
  aiAnalysis: 'AI Analysis',
  detectionId: 'Detection ID',
  account: 'Account',
  messageId: 'Message ID',
  confidence: 'confidence',
  severityCritical: 'CRITICAL',
  severityHigh: 'HIGH',
  severityMedium: 'MEDIUM',
  severityLow: 'LOW',
  emailSubjectPrefix: 'Harmful Content',
  emailMessagePreviewHeading: 'Message Preview:',
  emailAiAnalysisHeading: 'AI Analysis:',
  emailFooterAutomated: 'This is an automated alert from Magenli App',
  emailFooterReason:
    'You received this email because harmful content was detected in your monitored WhatsApp messages',
  categories: {
    THREATS_VIOLENCE: 'Threats / Violence',
    HARASSMENT: 'Harassment',
    HATE_SPEECH: 'Hate Speech',
    SEXUAL_CONTENT: 'Sexual Content',
    SELF_HARM: 'Self Harm',
    PROFANITY: 'Profanity',
    RUDE_DISRESPECTFUL: 'Rude / Disrespectful',
    POLL: 'Poll',
  },
};

const he: AlertStrings = {
  header: 'זוהה תוכן מזיק',
  category: 'קטגוריה',
  severity: 'חומרה',
  sender: 'שולח',
  chat: "צ'אט",
  time: 'זמן',
  type: 'סוג',
  preview: 'תצוגה מקדימה',
  aiAnalysis: 'ניתוח AI',
  detectionId: 'מזהה זיהוי',
  account: 'חשבון',
  messageId: 'מזהה הודעה',
  confidence: 'ודאות',
  severityCritical: 'קריטי',
  severityHigh: 'גבוה',
  severityMedium: 'בינוני',
  severityLow: 'נמוך',
  emailSubjectPrefix: 'תוכן מזיק',
  emailMessagePreviewHeading: 'תצוגה מקדימה של ההודעה:',
  emailAiAnalysisHeading: 'ניתוח AI:',
  emailFooterAutomated: 'זוהי התראה אוטומטית מ-Magenli App',
  emailFooterReason:
    'קיבלת מייל זה מכיוון שזוהה תוכן מזיק בהודעות WhatsApp המנוטרות שלך',
  categories: {
    THREATS_VIOLENCE: 'איומים / אלימות',
    HARASSMENT: 'הטרדה',
    HATE_SPEECH: 'דברי שנאה',
    SEXUAL_CONTENT: 'תוכן מיני',
    SELF_HARM: 'פגיעה עצמית',
    PROFANITY: 'גידופים',
    RUDE_DISRESPECTFUL: 'גסות / חוסר כבוד',
    POLL: 'סקר',
  },
};

const ru: AlertStrings = {
  header: 'ОБНАРУЖЕН ОПАСНЫЙ КОНТЕНТ',
  category: 'Категория',
  severity: 'Серьёзность',
  sender: 'Отправитель',
  chat: 'Чат',
  time: 'Время',
  type: 'Тип',
  preview: 'Предпросмотр',
  aiAnalysis: 'Анализ ИИ',
  detectionId: 'ID обнаружения',
  account: 'Аккаунт',
  messageId: 'ID сообщения',
  confidence: 'уверенность',
  severityCritical: 'КРИТИЧЕСКИЙ',
  severityHigh: 'ВЫСОКИЙ',
  severityMedium: 'СРЕДНИЙ',
  severityLow: 'НИЗКИЙ',
  emailSubjectPrefix: 'Опасный контент',
  emailMessagePreviewHeading: 'Предпросмотр сообщения:',
  emailAiAnalysisHeading: 'Анализ ИИ:',
  emailFooterAutomated: 'Это автоматическое оповещение от Magenli App',
  emailFooterReason:
    'Вы получили это письмо, потому что в отслеживаемых сообщениях WhatsApp был обнаружен опасный контент',
  categories: {
    THREATS_VIOLENCE: 'Угрозы / Насилие',
    HARASSMENT: 'Травля',
    HATE_SPEECH: 'Язык вражды',
    SEXUAL_CONTENT: 'Сексуальный контент',
    SELF_HARM: 'Самоповреждение',
    PROFANITY: 'Нецензурная лексика',
    RUDE_DISRESPECTFUL: 'Грубость / Неуважение',
    POLL: 'Опрос',
  },
};

const TABLES: Record<AlertLanguage, AlertStrings> = { en, he, ru };

export function alertStrings(lang: AlertLanguage | undefined | null): AlertStrings {
  return TABLES[(lang ?? 'en') as AlertLanguage] ?? en;
}

export function alertLocaleTag(lang: AlertLanguage | undefined | null): string {
  if (lang === 'he') return 'he-IL';
  if (lang === 'ru') return 'ru-RU';
  return 'en-US';
}
