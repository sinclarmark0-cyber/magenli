import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  isValidBehavioralAlertStatus,
  BehavioralAlertStatus,
} from '../../shared/prisma-types';

@Injectable()
export class BehavioralAlertsService {
  private readonly logger = new Logger(BehavioralAlertsService.name);

  constructor(private prisma: PrismaService) {}

  async findAllByAccount(
    accountId: string,
    filters?: { status?: string; pattern?: string; minSeverity?: number },
  ) {
    const where: any = { accountId };

    if (filters?.status && isValidBehavioralAlertStatus(filters.status)) {
      where.status = filters.status;
    }
    if (filters?.pattern) {
      where.pattern = filters.pattern;
    }
    if (filters?.minSeverity) {
      where.severity = { gte: filters.minSeverity };
    }

    const alerts = await this.prisma.behavioralAlert.findMany({
      where,
      orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }],
    });

    return alerts.map((alert) => ({
      ...alert,
      evidence: this.parseJsonField(alert.evidence, []),
    }));
  }

  async findById(id: string, accountId: string) {
    const alert = await this.prisma.behavioralAlert.findFirst({
      where: { id, accountId },
    });

    if (!alert) return null;

    return {
      ...alert,
      evidence: this.parseJsonField(alert.evidence, []),
    };
  }

  async updateStatus(id: string, accountId: string, status: string) {
    if (!isValidBehavioralAlertStatus(status)) {
      throw new Error(`Invalid status: ${status}`);
    }

    const alert = await this.prisma.behavioralAlert.findFirst({
      where: { id, accountId },
    });

    if (!alert) {
      return null;
    }

    const updateData: any = { status };

    // Always set timestamp when marking as read
    if (status === BehavioralAlertStatus.ACKNOWLEDGED && alert.status === BehavioralAlertStatus.ACTIVE) {
      updateData.acknowledgedAt = new Date();
    }

    return this.prisma.behavioralAlert.update({
      where: { id },
      data: updateData,
    });
  }

  async getSummary(accountId: string) {
    const activeAlerts = await this.prisma.behavioralAlert.findMany({
      where: { accountId, status: 'active' },
    });

    const high = activeAlerts.filter((a) => a.severity >= 7).length;
    const medium = activeAlerts.filter((a) => a.severity >= 4 && a.severity < 7).length;
    const low = activeAlerts.filter((a) => a.severity < 4).length;

    const byPattern: Record<string, number> = {};
    for (const alert of activeAlerts) {
      byPattern[alert.pattern] = (byPattern[alert.pattern] || 0) + 1;
    }

    let highestSeverityContact: { contactName: string; severity: number; pattern: string } | null = null;
    if (activeAlerts.length > 0) {
      const highest = activeAlerts.reduce((prev, curr) =>
        curr.severity > prev.severity ? curr : prev,
      );
      highestSeverityContact = {
        contactName: highest.contactName || highest.contactJid,
        severity: highest.severity,
        pattern: highest.pattern,
      };
    }

    return {
      totalActive: activeAlerts.length,
      bySeverity: { high, medium, low },
      byPattern,
      highestSeverityContact,
    };
  }

  private parseJsonField<T>(value: string | null | undefined, defaultValue: T): T {
    if (!value) return defaultValue;
    try {
      return JSON.parse(value);
    } catch {
      return defaultValue;
    }
  }
}
