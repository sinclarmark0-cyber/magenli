import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from './email.service';
import { ConfigService as AppConfigService } from './config.service';
import { AppConfig } from '@prisma/client';

const PATTERN_LABELS: Record<string, string> = {
  GROOMING: 'Grooming',
  MANIPULATION: 'Manipulation',
  ESCALATION: 'Escalation',
  ISOLATION: 'Isolation',
  CONTROLLING: 'Controlling Behavior',
  EMOTIONAL_ABUSE: 'Emotional Abuse',
  PEER_PRESSURE: 'Peer Pressure',
  INAPPROPRIATE_CONTACT: 'Inappropriate Contact',
};

const RISK_COLORS: Record<string, string> = {
  critical: '#d32f2f',
  high: '#f57c00',
  medium: '#fbc02d',
  low: '#7cb342',
  none: '#9e9e9e',
};

const COOLDOWN_MS = 24 * 60 * 60 * 1000;
const CLAIM_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour, hardcoded — no env var to tune

@Injectable()
export class BehavioralReportService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BehavioralReportService.name);
  private reportInterval: NodeJS.Timeout | null = null;

  constructor(
    private prisma: PrismaService,
    private emailService: EmailService,
    private appConfigService: AppConfigService,
  ) {}

  onModuleInit() {
    this.logger.log('Starting behavioral report service...');
    this.startReportScheduler();
  }

  onModuleDestroy() {
    if (this.reportInterval) {
      clearInterval(this.reportInterval);
      this.reportInterval = null;
    }
  }

  private startReportScheduler(): void {
    const CHECK_INTERVAL = 30 * 60 * 1000; // 30 minutes

    setTimeout(() => this.checkAndSendDigests(), 60 * 1000);

    this.reportInterval = setInterval(() => {
      this.checkAndSendDigests();
    }, CHECK_INTERVAL);

    this.logger.log('Behavioral report scheduler started (check interval: 30 minutes)');
  }

  private async recoverStuckClaims(): Promise<void> {
    const cutoff = new Date(Date.now() - CLAIM_TIMEOUT_MS);
    const result = await this.prisma.behavioralAlert.updateMany({
      where: {
        digestClaimedAt: { not: null, lt: cutoff },
        digestSentAt: null,
      },
      data: { digestClaimedAt: null },
    });
    if (result.count > 0) {
      this.logger.log(`behavioural_digest.swept count=${result.count}`);
    }
  }

  private async checkAndSendDigests(): Promise<void> {
    try {
      await this.recoverStuckClaims();
      const accounts = await this.prisma.whatsAppAccount.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          userId: true,
          AppConfig: {
            select: {
              enableBehavioralAlerts: true,
              alertEmail: true,
              enableEmailAlerts: true,
              gmailSenderEmail: true,
              gmailAppPasswordEnc: true,
            },
          },
        },
      });

      for (const account of accounts) {
        const config = account.AppConfig;
        if (
          !config?.enableBehavioralAlerts ||
          !config.enableEmailAlerts ||
          !config.alertEmail ||
          !config.gmailSenderEmail ||
          !config.gmailAppPasswordEnc
        ) {
          continue;
        }

        // 24h per-account cooldown derived from MAX(digestSentAt) — persists across worker restarts.
        const cooldown = await this.prisma.behavioralAlert.aggregate({
          where: { accountId: account.id },
          _max: { digestSentAt: true },
        });
        const lastSent = cooldown._max.digestSentAt;
        if (lastSent && Date.now() - lastSent.getTime() < COOLDOWN_MS) {
          this.logger.debug(`behavioural_digest.cooldown_active accountId=${account.id}`);
          continue;
        }

        // --- Atomic claim ---
        const claimToken = new Date(); // unique per tick (ms resolution)

        const candidateIds = (await this.prisma.behavioralAlert.findMany({
          where: {
            accountId: account.id,
            status: 'active',
            digestClaimedAt: null,
            digestSentAt: null,
          },
          select: { id: true },
        })).map((r) => r.id);

        if (candidateIds.length === 0) {
          continue;
        }

        const claimResult = await this.prisma.behavioralAlert.updateMany({
          where: {
            id: { in: candidateIds },
            digestClaimedAt: null,
          },
          data: { digestClaimedAt: claimToken },
        });

        if (claimResult.count === 0) {
          // Another tick beat us to all the rows.
          this.logger.debug(`behavioural_digest.claim_empty accountId=${account.id} reason=race_lost`);
          continue;
        }

        // Re-fetch rows we actually claimed (uniquely identified by the timestamp).
        const claimed = await this.prisma.behavioralAlert.findMany({
          where: { accountId: account.id, digestClaimedAt: claimToken },
        });

        this.logger.log(`behavioural_digest.claim_won accountId=${account.id} claimed_count=${claimed.length}`);

        try {
          const fullConfig = await this.appConfigService.getConfig(account.id);
          await this.sendDigest(account.id, account.name, config.alertEmail, claimed, fullConfig);

          // Mark sent — single updateMany, no I/O between sendDigest's await and this.
          await this.prisma.behavioralAlert.updateMany({
            where: { id: { in: claimed.map((a) => a.id) } },
            data: { digestSentAt: new Date() },
          });

          this.logger.log(`behavioural_digest.sent accountId=${account.id} alert_count=${claimed.length}`);
        } catch (error: any) {
          this.logger.error(
            `behavioural_digest.send_failed accountId=${account.id} alert_count=${claimed.length} error=${error.message}`,
          );
          // Leave claims in place — the recovery sweep will recycle them.
        }
      }
    } catch (error: any) {
      this.logger.error(`Error checking for behavioral digests: ${error.message}`, error.stack);
    }
  }

  private async sendDigest(
    accountId: string,
    accountName: string,
    recipientEmail: string,
    alerts: any[],
    userConfig: AppConfig,
  ): Promise<void> {
    const grouped = this.groupAlertsByContact(alerts);
    const highSeverity = alerts.filter((a) => a.severity >= 7).length;
    const medSeverity = alerts.filter((a) => a.severity >= 4 && a.severity < 7).length;
    const lowSeverity = alerts.filter((a) => a.severity < 4).length;

    const subject = highSeverity > 0
      ? `[${accountName}] Behavioral Alert Digest - ${highSeverity} HIGH severity concern(s)`
      : `[${accountName}] Behavioral Alert Digest - ${alerts.length} concern(s) detected`;

    const html = this.buildDigestHtml(accountName, grouped, { high: highSeverity, medium: medSeverity, low: lowSeverity });
    const text = this.buildDigestText(accountName, grouped, { high: highSeverity, medium: medSeverity, low: lowSeverity });

    await this.emailService.sendBehavioralDigest(recipientEmail, subject, html, text, accountId);
  }

  private groupAlertsByContact(alerts: any[]): Map<string, any[]> {
    const grouped = new Map<string, any[]>();
    for (const alert of alerts) {
      const key = alert.contactName || alert.contactJid;
      if (!grouped.has(key)) {
        grouped.set(key, []);
      }
      grouped.get(key)!.push(alert);
    }
    // Sort each group by severity descending
    for (const [, contactAlerts] of grouped) {
      contactAlerts.sort((a: any, b: any) => b.severity - a.severity);
    }
    return grouped;
  }

  private buildDigestHtml(
    accountName: string,
    grouped: Map<string, any[]>,
    counts: { high: number; medium: number; low: number },
  ): string {
    let contactSections = '';

    for (const [contactName, alerts] of grouped) {
      const maxSeverity = Math.max(...alerts.map((a: any) => a.severity));
      const riskColor = maxSeverity >= 7 ? RISK_COLORS.high : maxSeverity >= 4 ? RISK_COLORS.medium : RISK_COLORS.low;

      let patternRows = '';
      for (const alert of alerts) {
        const evidence = this.parseEvidence(alert.evidence);
        const evidenceHtml = evidence.slice(0, 3).map(
          (e: string) => `<li style="margin: 4px 0; color: #555; font-style: italic;">"${this.escapeHtml(e)}"</li>`,
        ).join('');

        patternRows += `
          <div style="margin: 10px 0; padding: 12px; background: #f9f9f9; border-radius: 6px; border-left: 3px solid ${riskColor};">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-weight: bold; color: #333;">${PATTERN_LABELS[alert.pattern] || alert.pattern}</span>
              <span style="padding: 2px 8px; border-radius: 12px; font-size: 12px; font-weight: bold; color: white; background: ${this.getSeverityColor(alert.severity)};">
                Severity: ${alert.severity}/10
              </span>
            </div>
            <p style="margin: 8px 0; color: #444;">${this.escapeHtml(alert.summary)}</p>
            ${evidenceHtml ? `<ul style="margin: 8px 0; padding-left: 20px;">${evidenceHtml}</ul>` : ''}
          </div>`;
      }

      contactSections += `
        <div style="margin: 20px 0; padding: 16px; background: white; border-radius: 8px; border: 1px solid #e0e0e0;">
          <h3 style="margin: 0 0 12px 0; color: #333; border-bottom: 2px solid ${riskColor}; padding-bottom: 8px;">
            ${this.escapeHtml(contactName)}
            <span style="font-size: 14px; font-weight: normal; color: #666;"> - ${alerts.length} pattern(s)</span>
          </h3>
          ${patternRows}
        </div>`;
    }

    return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; line-height: 1.6; color: #333; max-width: 650px; margin: 0 auto; padding: 20px; background: #f5f5f5;">
  <div style="background: #fff; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); overflow: hidden;">
    <div style="background: linear-gradient(135deg, #d32f2f, #c62828); color: white; padding: 24px; text-align: center;">
      <h1 style="margin: 0; font-size: 22px;">Behavioral Alert Digest</h1>
      <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">${this.escapeHtml(accountName)}</p>
    </div>

    <div style="padding: 24px;">
      <div style="display: flex; gap: 12px; margin-bottom: 24px; text-align: center;">
        <div style="flex: 1; padding: 12px; background: #ffebee; border-radius: 8px;">
          <div style="font-size: 24px; font-weight: bold; color: #d32f2f;">${counts.high}</div>
          <div style="font-size: 12px; color: #666;">High Severity</div>
        </div>
        <div style="flex: 1; padding: 12px; background: #fff3e0; border-radius: 8px;">
          <div style="font-size: 24px; font-weight: bold; color: #f57c00;">${counts.medium}</div>
          <div style="font-size: 12px; color: #666;">Medium</div>
        </div>
        <div style="flex: 1; padding: 12px; background: #f1f8e9; border-radius: 8px;">
          <div style="font-size: 24px; font-weight: bold; color: #7cb342;">${counts.low}</div>
          <div style="font-size: 12px; color: #666;">Low</div>
        </div>
      </div>

      ${contactSections}
    </div>

    <div style="background: #f5f5f5; padding: 20px; text-align: center; font-size: 12px; color: #666;">
      <p>Log in to your Magenli App dashboard for full details and to manage these alerts.</p>
      <p style="margin-top: 12px;">
        <strong>Pattern types:</strong> Grooming, Manipulation, Escalation, Isolation, Controlling, Emotional Abuse, Peer Pressure, Inappropriate Contact
      </p>
    </div>
  </div>
</body>
</html>`.trim();
  }

  private buildDigestText(
    accountName: string,
    grouped: Map<string, any[]>,
    counts: { high: number; medium: number; low: number },
  ): string {
    let text = `BEHAVIORAL ALERT DIGEST - ${accountName}\n`;
    text += `${'='.repeat(50)}\n\n`;
    text += `Summary: ${counts.high} high, ${counts.medium} medium, ${counts.low} low severity\n\n`;

    for (const [contactName, alerts] of grouped) {
      text += `--- ${contactName} (${alerts.length} pattern(s)) ---\n\n`;
      for (const alert of alerts) {
        text += `  Pattern: ${PATTERN_LABELS[alert.pattern] || alert.pattern}\n`;
        text += `  Severity: ${alert.severity}/10\n`;
        text += `  Summary: ${alert.summary}\n`;
        const evidence = this.parseEvidence(alert.evidence);
        if (evidence.length > 0) {
          text += `  Evidence:\n`;
          for (const e of evidence.slice(0, 3)) {
            text += `    - "${e}"\n`;
          }
        }
        text += '\n';
      }
    }

    text += `---\nLog in to your Magenli App dashboard for full details.\n`;
    return text;
  }

  private parseEvidence(evidence: string): string[] {
    try {
      const parsed = JSON.parse(evidence);
      if (!Array.isArray(parsed)) return [];

      // Handle enriched evidence format (array of objects with 'text' property)
      if (parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null && 'text' in parsed[0]) {
        return parsed.map((item: any) => {
          const sender = item.sender ? `${item.sender}: ` : '';
          return `${sender}"${item.text}"`;
        });
      }

      // Legacy format: array of strings
      return parsed.filter((e: any) => typeof e === 'string');
    } catch {
      return [];
    }
  }

  private getSeverityColor(severity: number): string {
    if (severity >= 7) return RISK_COLORS.high;
    if (severity >= 4) return RISK_COLORS.medium;
    return RISK_COLORS.low;
  }

  private escapeHtml(text: string): string {
    const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
    return text.replace(/[&<>"']/g, (char) => map[char]);
  }
}
