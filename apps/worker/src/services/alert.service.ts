import { Injectable, Logger } from '@nestjs/common';
import { HarmCategory } from '../shared/prisma-types';
import { AlertLanguage, alertLocaleTag, alertStrings } from './alert-i18n';

export interface AlertContext {
  detectionId: string;
  messageId: string;
  category: HarmCategory;
  confidence: number;
  reasoning: string;
  senderName: string;
  chatName: string;
  timestamp: Date;
  contentPreview: string;
  messageType: string;
  language?: AlertLanguage;
}

@Injectable()
export class AlertService {
  private readonly logger = new Logger(AlertService.name);

  formatAlertMessage(context: AlertContext): string {
    const lang = context.language ?? 'en';
    const s = alertStrings(lang);
    const emoji = this.getCategoryEmoji(context.category);
    const severityLabel = this.getSeverityLabel(context.confidence, lang);

    const message = `
🚨 *${s.header}* 🚨

${emoji} *${s.category}:* ${s.categories[context.category] ?? this.fallbackCategory(context.category)}
⚠️ *${s.severity}:* ${severityLabel} (${context.confidence}% ${s.confidence})

👤 *${s.sender}:* ${context.senderName}
💬 *${s.chat}:* ${context.chatName}
📅 *${s.time}:* ${this.formatTimestamp(context.timestamp, lang)}
📝 *${s.type}:* ${context.messageType}

*${s.preview}:*
${context.contentPreview}

*${s.aiAnalysis}:*
${context.reasoning}

---
${s.detectionId}: ${context.detectionId}
`.trim();

    return message;
  }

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

  private fallbackCategory(category: HarmCategory): string {
    return category.replace(/_/g, ' ');
  }

  private getSeverityLabel(confidence: number, lang: AlertLanguage): string {
    const s = alertStrings(lang);
    if (confidence >= 90) return s.severityCritical;
    if (confidence >= 80) return s.severityHigh;
    if (confidence >= 70) return s.severityMedium;
    return s.severityLow;
  }

  private formatTimestamp(timestamp: Date, lang: AlertLanguage): string {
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

  truncateContent(content: string, maxLength: number = 200): string {
    if (!content || content.length <= maxLength) {
      return content || '[No content]';
    }
    return content.substring(0, maxLength) + '...';
  }
}
