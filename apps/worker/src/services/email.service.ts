import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { HarmCategory } from '../shared/prisma-types';
import { AlertLanguage, alertLocaleTag, alertStrings } from './alert-i18n';

export interface EmailAlertContext {
  detectionId: string;
  messageId: string;
  accountId: string;
  accountName: string;
  category: HarmCategory;
  confidence: number;
  reasoning: string;
  senderName: string;
  chatName: string;
  chatId: string;
  timestamp: Date;
  contentPreview: string;
  messageType: string;
  language?: AlertLanguage;
}

export interface EmailDeletionContext {
  detectionId: string;
  messageId: string;
  accountId: string;
  category: HarmCategory;
  confidence: number;
  reasoning: string;
  senderName: string;
  chatName: string;
  chatId: string;
  timestamp: Date;
  deletedAt: Date;
  contentPreview: string;
  messageType: string;
}

interface SendEmailRequest {
  accountId: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  fromName?: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly backendUrl: string;
  private readonly internalApiKey: string;

  constructor() {
    this.backendUrl = process.env.BACKEND_INTERNAL_URL || process.env.BACKEND_URL || 'http://localhost:3000';
    this.internalApiKey = process.env.INTERNAL_API_KEY || '';
  }

  /**
   * Send a transactional email through the backend's internal email endpoint.
   */
  private async sendEmail(payload: SendEmailRequest): Promise<boolean> {
    if (!this.internalApiKey) {
      throw new Error('INTERNAL_API_KEY not configured in worker environment');
    }

    try {
      const response = await axios.post<{ sent: boolean }>(`${this.backendUrl}/api/email/send`, payload, {
        headers: {
          'Content-Type': 'application/json',
          'x-internal-api-key': this.internalApiKey,
        },
        timeout: 15000,
      });
      return response.data?.sent ?? false;
    } catch (error) {
      const msg = axios.isAxiosError(error)
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error);
      this.logger.error(`Failed to send email via backend relay: ${msg}`);
      throw error;
    }
  }

  private parseRecipients(recipientEmail: string): string[] {
    return recipientEmail
      .split(',')
      .map(email => email.trim())
      .filter(email => email.length > 0);
  }

  /**
   * Send an email alert for detected harmful content
   * Supports multiple recipients separated by commas
   */
  async sendAlert(recipientEmail: string, context: EmailAlertContext): Promise<void> {
    const s = alertStrings(context.language);
    const categoryName = s.categories[context.category] ?? this.formatCategory(context.category);
    const subject = `🚨 [${context.accountName}] ${s.emailSubjectPrefix} - ${categoryName}`;
    const htmlContent = this.formatEmailHtml(context);
    const textContent = this.formatEmailText(context);

    const recipients = this.parseRecipients(recipientEmail);

    if (recipients.length === 0) {
      this.logger.warn('No valid email recipients provided');
      return;
    }

    const sent = await this.sendEmail({
      accountId: context.accountId,
      to: recipients.join(', '),
      subject,
      html: htmlContent,
      text: textContent,
      fromName: 'Magenli App',
    });

    if (sent) {
      this.logger.log(`Email alert sent successfully to ${recipients.length} recipient(s): ${recipients.join(', ')}`);
    } else {
      this.logger.warn(`Email alert skipped for account ${context.accountId}: Gmail sender is not configured`);
    }
  }

  /**
   * Format category name for display (English fallback; localized via STRINGS table).
   */
  private formatCategory(category: HarmCategory): string {
    return category.replace(/_/g, ' ');
  }

  /**
   * Get severity label based on confidence, localized per language.
   */
  private getSeverityLabel(confidence: number, lang?: AlertLanguage): string {
    const s = alertStrings(lang);
    if (confidence >= 90) return s.severityCritical;
    if (confidence >= 80) return s.severityHigh;
    if (confidence >= 70) return s.severityMedium;
    return s.severityLow;
  }

  /**
   * Format chat name with group indicator.
   */
  private formatChatNameWithGroupIndicator(chatName: string, chatId: string): string {
    const isGroup = chatId.includes('@g.us');
    return isGroup ? `${chatName} (Group)` : chatName;
  }

  /**
   * Get emoji for harm category
   */
  private getCategoryEmoji(category: HarmCategory): string {
    const emojiMap: Record<HarmCategory, string> = {
      THREATS_VIOLENCE: '⚔️',
      HARASSMENT: '🎯',
      HATE_SPEECH: '🚫',
      SEXUAL_CONTENT: '🔞',
      SELF_HARM: '💔',
      PROFANITY: '🤬',
      RUDE_DISRESPECTFUL: '😒',
      POLL: '🗳️',
    };
    return emojiMap[category] || '⚠️';
  }

  /**
   * Format timestamp for display, localized per language.
   */
  private formatTimestamp(timestamp: Date, lang?: AlertLanguage): string {
    return new Intl.DateTimeFormat(alertLocaleTag(lang), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(timestamp);
  }

  /**
   * Format email content as HTML, localized per context.language.
   */
  private formatEmailHtml(context: EmailAlertContext): string {
    const lang = this.normalizeLanguage(context.language);
    const s = alertStrings(lang);
    const dir = lang === 'he' ? 'rtl' : 'ltr';
    const emoji = this.getCategoryEmoji(context.category);
    const severityLabel = this.getSeverityLabel(context.confidence, lang);
    const severityColor = this.getSeverityColor(context.confidence);
    const categoryName = s.categories[context.category] ?? this.formatCategory(context.category);

    return `
<!DOCTYPE html>
<html dir="${dir}" lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${s.header}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); overflow: hidden;">
    <div style="background-color: #d32f2f; color: white; padding: 20px; text-align: center;">
      <h1 style="margin: 0; font-size: 24px;">🚨 ${s.header}</h1>
    </div>

    <div style="padding: 30px;">
      <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0;">
        <h2 style="margin-top: 0; color: #856404;">${emoji} ${categoryName}</h2>
        <p>
          <span style="font-weight: bold; color: #856404;">${s.severity}:</span>
          <span style="display: inline-block; padding: 4px 12px; border-radius: 4px; font-weight: bold; font-size: 12px; color: white; background-color: ${severityColor};">${severityLabel}</span>
          <span style="margin-left: 10px; color: #856404;">${context.confidence}% ${s.confidence}</span>
        </p>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">📱 ${s.account}:</span>
        <span style="color: #333;">${this.escapeHtml(context.accountName)}</span>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">👤 ${s.sender}:</span>
        <span style="color: #333;">${this.escapeHtml(context.senderName)}</span>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">💬 ${s.chat}:</span>
        <span style="color: #333;">${this.escapeHtml(this.formatChatNameWithGroupIndicator(context.chatName, context.chatId))}</span>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">📅 ${s.time}:</span>
        <span style="color: #333;">${this.formatTimestamp(context.timestamp, lang)}</span>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">📝 ${s.type}:</span>
        <span style="color: #333;">${context.messageType}</span>
      </div>

      <h3>${s.emailMessagePreviewHeading}</h3>
      <div style="background-color: #f9f9f9; padding: 15px; border-radius: 4px; margin: 15px 0; font-family: monospace; white-space: pre-wrap; word-wrap: break-word;">${this.escapeHtml(context.contentPreview)}</div>

      <h3>${s.emailAiAnalysisHeading}</h3>
      <div style="background-color: #e3f2fd; padding: 15px; border-radius: 4px; margin: 15px 0; border-left: 4px solid #2196f3;">${this.escapeHtml(context.reasoning)}</div>

      <div style="margin-top: 30px; padding: 15px; background-color: #f5f5f5; border-radius: 4px; font-size: 12px; color: #666;">
        <strong>${s.detectionId}:</strong> ${context.detectionId}<br>
        <strong>${s.messageId}:</strong> ${context.messageId}
      </div>
    </div>

    <div style="background-color: #f5f5f5; padding: 20px; text-align: center; font-size: 12px; color: #666;">
      <p>${s.emailFooterAutomated}</p>
      <p>${s.emailFooterReason}</p>
    </div>
  </div>
</body>
</html>
    `.trim();
  }

  /**
   * Format email content as plain text, localized per context.language.
   */
  private formatEmailText(context: EmailAlertContext): string {
    const lang = this.normalizeLanguage(context.language);
    const s = alertStrings(lang);
    const emoji = this.getCategoryEmoji(context.category);
    const severityLabel = this.getSeverityLabel(context.confidence, lang);
    const categoryName = s.categories[context.category] ?? this.formatCategory(context.category);

    return `
🚨 ${s.header} 🚨

${emoji} ${s.category}: ${categoryName}
⚠️ ${s.severity}: ${severityLabel} (${context.confidence}% ${s.confidence})

📱 ${s.account}: ${context.accountName}
👤 ${s.sender}: ${context.senderName}
💬 ${s.chat}: ${this.formatChatNameWithGroupIndicator(context.chatName, context.chatId)}
📅 ${s.time}: ${this.formatTimestamp(context.timestamp, lang)}
📝 ${s.type}: ${context.messageType}

${s.emailMessagePreviewHeading}
${context.contentPreview}

${s.emailAiAnalysisHeading}
${context.reasoning}

---
${s.detectionId}: ${context.detectionId}
${s.messageId}: ${context.messageId}

---
${s.emailFooterAutomated}
${s.emailFooterReason}
    `.trim();
  }

  /**
   * Get severity color for HTML badges
   */
  private getSeverityColor(confidence: number): string {
    if (confidence >= 90) return '#d32f2f'; // Red - Critical
    if (confidence >= 80) return '#f57c00'; // Orange - High
    if (confidence >= 70) return '#fbc02d'; // Yellow - Medium
    return '#7cb342'; // Green - Low
  }

  /**
   * Escape HTML special characters
   */
  private escapeHtml(text: string): string {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    };
    return text.replace(/[&<>"']/g, (char) => map[char]);
  }

  /**
   * Normalize a language value to a supported alert locale.
   * Falls back to English for unsupported or missing values so the HTML
   * `lang` attribute always contains a valid BCP 47 tag.
   */
  private normalizeLanguage(lang: AlertLanguage | undefined | null): AlertLanguage {
    if (lang === 'he' || lang === 'ru') return lang;
    return 'en';
  }

  /**
   * Send an email notification for deleted harmful content
   * Supports multiple recipients separated by commas
   */
  async sendDeletionNotification(recipientEmail: string, context: EmailDeletionContext): Promise<void> {
    const subject = `🗑️ Harmful Message Deleted - ${this.formatCategory(context.category)}`;
    const htmlContent = this.formatDeletionEmailHtml(context);
    const textContent = this.formatDeletionEmailText(context);

    const recipients = this.parseRecipients(recipientEmail);

    if (recipients.length === 0) {
      this.logger.warn('No valid email recipients provided');
      return;
    }

    await this.sendEmail({
      accountId: context.accountId,
      to: recipients.join(', '),
      subject,
      html: htmlContent,
      text: textContent,
      fromName: 'Magenli App',
    });

    this.logger.log(`Deletion notification email sent successfully to ${recipients.length} recipient(s): ${recipients.join(', ')}`);
  }

  /**
   * Format deletion notification email content as HTML
   */
  private formatDeletionEmailHtml(context: EmailDeletionContext): string {
    const emoji = this.getCategoryEmoji(context.category);
    const severityLabel = this.getSeverityLabel(context.confidence);
    const severityColor = this.getSeverityColor(context.confidence);

    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Message Deleted</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); overflow: hidden;">
    <div style="background-color: #1976d2; color: white; padding: 20px; text-align: center;">
      <h1 style="margin: 0; font-size: 24px;">🗑️ HARMFUL MESSAGE DELETED</h1>
    </div>

    <div style="padding: 30px;">
      <div style="background-color: #e3f2fd; border-left: 4px solid #2196f3; padding: 15px; margin: 20px 0;">
        <p style="margin: 0; font-size: 16px; color: #0d47a1;">A harmful message was automatically deleted from your WhatsApp for your protection.</p>
      </div>

      <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0;">
        <h2 style="margin-top: 0; color: #856404;">${emoji} ${this.formatCategory(context.category)}</h2>
        <p>
          <span style="font-weight: bold; color: #856404;">Severity:</span>
          <span style="display: inline-block; padding: 4px 12px; border-radius: 4px; font-weight: bold; font-size: 12px; color: white; background-color: ${severityColor};">${severityLabel}</span>
          <span style="margin-left: 10px; color: #856404;">${context.confidence}% confidence</span>
        </p>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">👤 Sender:</span>
        <span style="color: #333;">${this.escapeHtml(context.senderName)}</span>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">💬 Chat:</span>
        <span style="color: #333;">${this.escapeHtml(this.formatChatNameWithGroupIndicator(context.chatName, context.chatId))}</span>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">📅 Received:</span>
        <span style="color: #333;">${this.formatTimestamp(context.timestamp)}</span>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">🗑️ Deleted:</span>
        <span style="color: #333;">${this.formatTimestamp(context.deletedAt)}</span>
      </div>

      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 120px;">📝 Type:</span>
        <span style="color: #333;">${context.messageType}</span>
      </div>

      <h3>Message Preview:</h3>
      <div style="background-color: #f9f9f9; padding: 15px; border-radius: 4px; margin: 15px 0; font-family: monospace; white-space: pre-wrap; word-wrap: break-word;">${this.escapeHtml(context.contentPreview)}</div>

      <h3>AI Analysis:</h3>
      <div style="background-color: #e3f2fd; padding: 15px; border-radius: 4px; margin: 15px 0; border-left: 4px solid #2196f3;">${this.escapeHtml(context.reasoning)}</div>

      <div style="margin-top: 30px; padding: 15px; background-color: #f5f5f5; border-radius: 4px; font-size: 12px; color: #666;">
        <strong>Detection ID:</strong> ${context.detectionId}<br>
        <strong>Message ID:</strong> ${context.messageId}
      </div>
    </div>

    <div style="background-color: #f5f5f5; padding: 20px; text-align: center; font-size: 12px; color: #666;">
      <p>This is an automated notification from Magenli App</p>
      <p>The message was deleted from your WhatsApp but remains in the database for audit purposes</p>
      <p>You can disable auto-deletion in your settings</p>
    </div>
  </div>
</body>
</html>
    `.trim();
  }

  /**
   * Format deletion notification email content as plain text
   */
  private formatDeletionEmailText(context: EmailDeletionContext): string {
    const emoji = this.getCategoryEmoji(context.category);
    const severityLabel = this.getSeverityLabel(context.confidence);

    return `
🗑️ HARMFUL MESSAGE DELETED 🗑️

A harmful message was automatically deleted from your WhatsApp for your protection.

${emoji} Category: ${this.formatCategory(context.category)}
⚠️ Severity: ${severityLabel} (${context.confidence}% confidence)

 👤 Sender: ${context.senderName}
 💬 Chat: ${this.formatChatNameWithGroupIndicator(context.chatName, context.chatId)}
 📅 Received: ${this.formatTimestamp(context.timestamp)}
 🗑️ Deleted: ${this.formatTimestamp(context.deletedAt)}
 📝 Type: ${context.messageType}

Message Preview:
${context.contentPreview}

AI Analysis:
${context.reasoning}

---
Detection ID: ${context.detectionId}
Message ID: ${context.messageId}

---
This is an automated notification from Magenli App
The message was deleted from your WhatsApp but remains in the database for audit purposes
You can disable auto-deletion in your settings
    `.trim();
  }

  /**
   * Send a behavioral alert digest email
   */
  async sendBehavioralDigest(
    recipientEmail: string,
    subject: string,
    htmlContent: string,
    textContent: string,
    accountId: string,
  ): Promise<void> {
    const recipients = this.parseRecipients(recipientEmail);

    if (recipients.length === 0) {
      this.logger.warn('No valid email recipients for behavioral digest');
      return;
    }

    const sent = await this.sendEmail({
      accountId,
      to: recipients.join(', '),
      subject,
      html: htmlContent,
      text: textContent,
      fromName: 'Magenli App',
    });

    if (sent) {
      this.logger.log(
        `Behavioral digest sent to ${recipients.length} recipient(s).`,
      );
    } else {
      this.logger.warn(`Behavioral digest skipped for account ${accountId}: Gmail sender is not configured`);
    }
  }
}
