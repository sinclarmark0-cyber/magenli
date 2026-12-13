import { EmailService, EmailAlertContext } from '../services/email.service';
import { AlertLanguage } from '../services/alert-i18n';
import { HarmCategory } from '../shared/prisma-types';

const envLang = process.env.LANG as AlertLanguage;
const language: AlertLanguage = envLang === 'he' || envLang === 'ru' ? envLang : 'en';

const context: EmailAlertContext = {
  detectionId: 'det-123',
  messageId: 'msg-123',
  accountId: 'account-123',
  accountName: 'Test Account',
  category: HarmCategory.HARASSMENT,
  confidence: 85,
  reasoning: 'Detected harassment patterns in the message content.',
  senderName: 'Test Sender',
  chatName: 'Test Chat',
  chatId: 'chat-123@c.us',
  timestamp: new Date('2024-01-01T12:00:00Z'),
  contentPreview: 'This is a harmful message preview with <script> and & special chars.',
  messageType: 'TEXT',
  language,
};

const service = new EmailService();
// @ts-expect-error private method
const html = service.formatEmailHtml(context);
// @ts-expect-error private method
const text = service.formatEmailText(context);

console.log('=== HTML ===');
console.log(html);
console.log('\n=== TEXT ===');
console.log(text);
