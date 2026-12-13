import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { decrypt } from '@magenli/shared';
import { PrismaService } from '../../database/prisma.service';

export interface BaseEmailContext {
  userId: string;
  accountName: string;
  timestamp: Date;
}

export interface DisconnectEmailContext extends BaseEmailContext {
  reason: string;
}

export interface RawEmailPayload {
  accountId: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  fromName?: string;
}

interface CachedGmailTransporter {
  senderEmail: string;
  passwordEnc: string;
  transporter: Transporter;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly transporters = new Map<string, CachedGmailTransporter>();

  constructor(private readonly prisma: PrismaService) {}

  private async getAccountTransporter(
    accountId: string,
    throwIfMissing = false,
  ): Promise<{ transporter: Transporter; senderEmail: string } | null> {
    const config = await this.prisma.appConfig.findUnique({
      where: { accountId },
      select: { gmailSenderEmail: true, gmailAppPasswordEnc: true },
    });

    if (!config?.gmailSenderEmail || !config.gmailAppPasswordEnc) {
      if (throwIfMissing) {
        throw new BadRequestException(
          'Gmail sender is not configured. Add your Gmail address and app password in Settings → Notifications.',
        );
      }
      return null;
    }

    const { gmailSenderEmail: senderEmail, gmailAppPasswordEnc: passwordEnc } = config;
    const cached = this.transporters.get(accountId);
    if (
      cached &&
      cached.senderEmail === senderEmail &&
      cached.passwordEnc === passwordEnc
    ) {
      return { transporter: cached.transporter, senderEmail };
    }

    const transporter = this.createGmailTransporter(senderEmail, decrypt(passwordEnc));

    this.transporters.set(accountId, { senderEmail, passwordEnc, transporter });
    return { transporter, senderEmail };
  }

  private createGmailTransporter(senderEmail: string, appPassword: string): Transporter {
    return nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: senderEmail,
        pass: appPassword,
      },
      connectionTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  async verifyGmailCredentials(senderEmail: string, appPassword: string): Promise<void> {
    try {
      const transporter = this.createGmailTransporter(senderEmail, appPassword);
      await transporter.verify();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Gmail SMTP verification failed: ${reason}`);
      throw new BadRequestException(
        `Could not connect to Gmail with these credentials. Please check your Gmail address and app password. (${reason})`,
      );
    }
  }

  private parseRecipients(recipientEmail: string): string[] {
    return recipientEmail
      .split(',')
      .map(email => email.trim())
      .filter(email => email.length > 0);
  }

  async sendRawEmail(payload: RawEmailPayload): Promise<boolean> {
    const accountTransport = await this.getAccountTransporter(payload.accountId);
    if (!accountTransport) {
      this.logger.warn(
        `Skipping email to ${payload.to}: Gmail sender is not configured for account ${payload.accountId}`,
      );
      return false;
    }

    const { transporter, senderEmail } = accountTransport;
    const from = payload.fromName ? `"${payload.fromName}" <${senderEmail}>` : senderEmail;
    await transporter.sendMail({
      from,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    });
    return true;
  }

  private async sendEmail(
    accountId: string,
    recipientEmail: string,
    subject: string,
    htmlContent: string,
    textContent: string,
    contextLabel: string,
  ): Promise<void> {
    const recipients = this.parseRecipients(recipientEmail);

    if (recipients.length === 0) {
      this.logger.warn(`No valid email recipients provided for ${contextLabel}`);
      return;
    }

    const sent = await this.sendRawEmail({
      accountId,
      to: recipients.join(', '),
      subject,
      html: htmlContent,
      text: textContent,
      fromName: 'Magenli App',
    });

    if (sent) {
      this.logger.log(
        `${contextLabel} email sent to ${recipients.length} recipient(s): ${recipients.join(', ')}`,
      );
    }
  }

  async sendDisconnectAlert(
    accountId: string,
    recipientEmail: string,
    context: DisconnectEmailContext
  ): Promise<void> {
    try {
      await this.sendEmail(
        accountId,
        recipientEmail,
        '⚠ WhatsApp Disconnected — Action Required',
        this.formatDisconnectEmailHtml(context),
        this.formatDisconnectEmailText(context),
        'disconnect alert',
      );
    } catch (error) {
      this.logger.error(
        `Failed to send disconnect alert email: ${error.message}`,
        error.stack
      );
      throw error;
    }
  }

  async sendTestEmail(accountId: string, recipientEmail: string): Promise<void> {
    const recipients = this.parseRecipients(recipientEmail);

    if (recipients.length === 0) {
      throw new BadRequestException('No valid email recipients provided');
    }

    try {
      const accountTransport = await this.getAccountTransporter(accountId, true);
      if (!accountTransport) return;

      const { transporter, senderEmail } = accountTransport;
      await transporter.sendMail({
        from: `"Magenli App" <${senderEmail}>`,
        to: recipients.join(', '),
        subject: 'Test email from Magenli App',
        text: 'This is a test email to confirm your alert settings are working correctly.',
        html: this.renderEmailTemplate({
          title: 'Test Email',
          headerColor: '#10B981',
          headerText: 'Test Email',
          bodyHtml: `
            <p>This is a test email to confirm your alert settings are working correctly.</p>
            <p>If you received this email, your alert email address is configured properly.</p>
          `,
        }),
      });

      this.logger.log(
        `Test email sent to ${recipients.length} recipient(s): ${recipients.join(', ')}`,
      );
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error(
        `Failed to send test email: ${error.message}`,
        error.stack,
      );
      throw new BadRequestException(
        `Failed to send test email via Gmail. Please check your Gmail address and app password. (${error.message})`,
      );
    }
  }

  private formatTimestamp(date: Date): string {
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    }).format(date);
  }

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

  private renderEmailTemplate({
    title,
    headerColor,
    headerText,
    bodyHtml,
  }: {
    title: string;
    headerColor: string;
    headerText: string;
    bodyHtml: string;
  }): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${this.escapeHtml(title)}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); overflow: hidden;">
    <div style="background-color: ${headerColor}; color: white; padding: 20px; text-align: center;">
      <h1 style="margin: 0; font-size: 24px;">${this.escapeHtml(headerText)}</h1>
    </div>

    <div style="padding: 30px;">
      ${bodyHtml.trim()}
    </div>

    <div style="background-color: #f5f5f5; padding: 20px; text-align: center; font-size: 12px; color: #666;">
      <p>This is an automated message from Magenli App</p>
      <p>You received this email because your WhatsApp account is connected to the monitoring system</p>
    </div>
  </div>
</body>
</html>
    `.trim();
  }

  private formatDetailRow(label: string, value: string): string {
    return `
      <div style="margin: 15px 0; padding: 10px 0; border-bottom: 1px solid #eee;">
        <span style="font-weight: bold; color: #666; display: inline-block; width: 180px;">${label}</span>
        <span style="color: #333;">${value}</span>
      </div>
    `;
  }

  private formatInfoBox(color: string, borderColor: string, title: string, content: string): string {
    return `
      <div style="background-color: ${color}; border-left: 4px solid ${borderColor}; padding: 15px; margin: 20px 0;">
        <h3 style="margin-top: 0; color: ${borderColor};">${title}</h3>
        ${content}
      </div>
    `;
  }

  private formatDisconnectEmailHtml(context: DisconnectEmailContext): string {
    const body = `
      <div style="background-color: #fff3e0; border-left: 4px solid #ff9800; padding: 15px; margin: 20px 0;">
        <p style="margin: 0; font-size: 16px; font-weight: bold; color: #e65100;">Your WhatsApp account "${this.escapeHtml(context.accountName)}" has been disconnected from SafeGuard.</p>
      </div>

      <h2 style="color: #333; margin-top: 30px;">Disconnect Details:</h2>

      ${this.formatDetailRow('⏰ Time:', this.formatTimestamp(context.timestamp))}
      ${this.formatDetailRow('📱 Account:', this.escapeHtml(context.accountName))}
      ${this.formatDetailRow('⚠ Reason:', this.escapeHtml(context.reason))}
      ${this.formatDetailRow('👤 User ID:', this.escapeHtml(context.userId))}

      ${this.formatInfoBox(
        '#ffebee', '#f44336', 'What This Means:',
        `<ul style="margin: 10px 0; padding-left: 20px; color: #c62828;">
          <li style="margin: 8px 0;">Your WhatsApp messages are no longer being monitored by SafeGuard</li>
          <li style="margin: 8px 0;">You will not receive detection alerts until the connection is restored</li>
          <li style="margin: 8px 0;">Any pending messages may not be processed</li>
        </ul>`
      )}

      ${this.formatInfoBox(
        '#e3f2fd', '#2196f3', 'To Reconnect:',
        `<ol style="margin: 10px 0; padding-left: 20px; color: #0d47a1;">
          <li style="margin: 8px 0;">Open SafeGuard and go to <strong>Settings → System</strong></li>
          <li style="margin: 8px 0;">Tap <strong>"Regenerate QR Code"</strong> to clear stale credentials</li>
          <li style="margin: 8px 0;">Scan the new QR code with your phone</li>
        </ol>`
      )}

      <div style="background-color: #fff3e0; border-left: 4px solid #ff9800; padding: 15px; margin: 20px 0;">
        <p style="margin: 0; font-size: 14px; color: #e65100;"><strong>Note:</strong> If the disconnection was due to a network issue, SafeGuard will automatically attempt to reconnect. If reconnection fails, you will receive this alert.</p>
      </div>
    `;

    return this.renderEmailTemplate({
      title: 'WhatsApp Disconnected',
      headerColor: '#ff9800',
      headerText: '⚠ WhatsApp Disconnected',
      bodyHtml: body,
    });
  }

  private formatDisconnectEmailText(context: DisconnectEmailContext): string {
    return `
⚠ WHATSAPP DISCONNECTED ⚠

Your WhatsApp account "${context.accountName}" has been disconnected from SafeGuard.

Disconnect Details:
⏰ Time: ${this.formatTimestamp(context.timestamp)}
📱 Account: ${context.accountName}
⚠ Reason: ${context.reason}
👤 User ID: ${context.userId}

What This Means:
• Your WhatsApp messages are no longer being monitored by SafeGuard
• You will not receive detection alerts until the connection is restored
• Any pending messages may not be processed

To Reconnect:
1. Open SafeGuard and go to Settings → System
2. Tap "Regenerate QR Code" to clear stale credentials
3. Scan the new QR code with your phone

Note: If the disconnection was due to a network issue, SafeGuard will automatically attempt to reconnect. If reconnection fails, you will receive this alert.

---
This is an automated alert from Magenli App
You received this email because your WhatsApp account was disconnected from the monitoring system
    `.trim();
  }
}
