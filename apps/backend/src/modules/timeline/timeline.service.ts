import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface TimelineDataPoint {
  date: string;
  messageCount: number;
  detectionCount: number;
  avgConfidence: number | null;
  riskScore: number;
  sentiment: number | null;
  topics: string[];
  patterns: string[];
}

export interface TimelineData {
  chatId: string;
  contactJid: string;
  contactName: string | null;
  dataPoints: TimelineDataPoint[];
  currentRiskScore: number;
  riskTrend: 'increasing' | 'decreasing' | 'stable';
  riskChange: number;
  totalMessages: number;
  totalDetections: number;
  firstMessageDate: string | null;
  lastMessageDate: string | null;
}

export interface RiskProgressionPoint {
  date: string;
  riskScore: number;
  sentiment: number | null;
  hasAlert: boolean;
  hasDetection: boolean;
}

export interface ComparisonData {
  chatId: string;
  contactName: string | null;
  avgRiskScore: number;
  detectionRate: number;
  sentimentTrend: 'positive' | 'negative' | 'neutral';
  totalMessages: number;
  totalDetections: number;
}

@Injectable()
export class TimelineService {
  private readonly logger = new Logger(TimelineService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Generate daily snapshots for all chats in an account
   */
  async generateSnapshots(accountId: string): Promise<{ generated: number; updated: number }> {
    this.logger.log(`[generateSnapshots] Starting for account ${accountId}`);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Get all unique chats for this account
    const chats = await this.prisma.message.groupBy({
      by: ['chatId', 'senderId', 'senderName'],
      where: { accountId },
      _count: true,
    });

    // Get unique chatIds
    const uniqueChats = new Map<string, { senderId: string; senderName: string }>();
    for (const chat of chats) {
      if (!uniqueChats.has(chat.chatId)) {
        uniqueChats.set(chat.chatId, {
          senderId: chat.senderId,
          senderName: chat.senderName,
        });
      }
    }

    let generated = 0;
    let updated = 0;

    for (const [chatId, chatInfo] of uniqueChats) {
      try {
        const result = await this.generateSnapshotForChat(
          accountId,
          chatId,
          chatInfo.senderId,
          chatInfo.senderName,
          today,
        );
        if (result === 'created') generated++;
        else if (result === 'updated') updated++;
      } catch (error: any) {
        this.logger.error(
          `[generateSnapshots] Error for chat ${chatId}: ${error.message}`,
        );
      }
    }

    this.logger.log(
      `[generateSnapshots] Completed: ${generated} created, ${updated} updated`,
    );
    return { generated, updated };
  }

  /**
   * Generate snapshot for a specific chat on a specific date
   */
  private async generateSnapshotForChat(
    accountId: string,
    chatId: string,
    contactJid: string,
    contactName: string,
    date: Date,
  ): Promise<'created' | 'updated' | 'skipped'> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    // Get message count for the day
    const messageCount = await this.prisma.message.count({
      where: {
        accountId,
        chatId,
        timestamp: { gte: startOfDay, lte: endOfDay },
      },
    });

    // Get detections for the day
    const detections = await this.prisma.detection.findMany({
      where: {
        accountId,
        Message: {
          chatId,
          timestamp: { gte: startOfDay, lte: endOfDay },
        },
      },
      select: { confidence: true },
    });

    const detectionCount = detections.length;
    const avgConfidence =
      detectionCount > 0
        ? detections.reduce((sum, d) => sum + d.confidence, 0) / detectionCount
        : null;

    // Get chat insights for sentiment
    const chatInsight = await this.prisma.chatInsights.findUnique({
      where: { accountId_chatId: { accountId, chatId } },
    });
    const sentiment = chatInsight?.sentimentScore ?? null;
    const topics = chatInsight?.topics
      ? this.parseJsonField<string[]>(chatInsight.topics, [])
      : [];

    // Get active behavioral alerts for patterns
    const activeAlerts = await this.prisma.behavioralAlert.findMany({
      where: { accountId, chatId, status: 'active' },
      select: { pattern: true, severity: true },
    });
    const patterns = activeAlerts.map((a) => a.pattern);
    const maxSeverity =
      activeAlerts.length > 0
        ? Math.max(...activeAlerts.map((a) => a.severity))
        : 0;

    // Calculate risk score
    const riskScore = this.calculateRiskScore(
      messageCount,
      detectionCount,
      avgConfidence,
      maxSeverity,
      sentiment,
    );

    // Upsert the snapshot
    const existing = await this.prisma.timelineSnapshot.findUnique({
      where: { accountId_chatId_date: { accountId, chatId, date: startOfDay } },
    });

    await this.prisma.timelineSnapshot.upsert({
      where: { accountId_chatId_date: { accountId, chatId, date: startOfDay } },
      create: {
        accountId,
        chatId,
        contactJid,
        contactName,
        date: startOfDay,
        messageCount,
        detectionCount,
        avgConfidence,
        riskScore,
        sentiment,
        topics: JSON.stringify(topics),
        patterns: JSON.stringify(patterns),
      },
      update: {
        messageCount,
        detectionCount,
        avgConfidence,
        riskScore,
        sentiment,
        topics: JSON.stringify(topics),
        patterns: JSON.stringify(patterns),
      },
    });

    return existing ? 'updated' : 'created';
  }

  /**
   * Calculate composite risk score (0-100)
   */
  private calculateRiskScore(
    messageCount: number,
    detectionCount: number,
    avgConfidence: number | null,
    alertSeverity: number,
    sentiment: number | null,
  ): number {
    // Detection frequency (0-1): what percentage of messages have detections
    const detectionFrequency =
      messageCount > 0 ? Math.min(detectionCount / messageCount, 1) : 0;

    // Confidence score (0-1): average confidence normalized
    const confidenceScore = avgConfidence ? avgConfidence / 100 : 0;

    // Behavioral alert severity (0-1): normalized from 1-10 scale
    const severityScore = alertSeverity / 10;

    // Sentiment score (0-1): negative sentiment increases risk
    // Sentiment is -1 to 1, so we convert negative to positive risk
    const sentimentRisk = sentiment !== null ? Math.max(0, -sentiment) : 0;

    // Weighted average
    const riskScore =
      (detectionFrequency * 0.4 +
        confidenceScore * 0.3 +
        severityScore * 0.2 +
        sentimentRisk * 0.1) *
      100;

    return Math.round(riskScore * 10) / 10; // Round to 1 decimal
  }

  /**
   * Get timeline data for a specific chat
   */
  async getTimelineData(
    accountId: string,
    chatId: string,
    range: '7d' | '30d' | '90d' | 'all' = '30d',
  ): Promise<TimelineData> {
    const rangeDate = this.getRangeStartDate(range);

    const snapshots = await this.prisma.timelineSnapshot.findMany({
      where: {
        accountId,
        chatId,
        ...(rangeDate && { date: { gte: rangeDate } }),
      },
      orderBy: { date: 'asc' },
    });

    // Get chat info if no snapshots
    let contactJid = '';
    let contactName: string | null = null;

    if (snapshots.length > 0) {
      contactJid = snapshots[0].contactJid;
      contactName = snapshots[0].contactName;
    } else {
      const firstMessage = await this.prisma.message.findFirst({
        where: { accountId, chatId },
        select: { senderId: true, senderName: true },
      });
      if (firstMessage) {
        contactJid = firstMessage.senderId;
        contactName = firstMessage.senderName;
      }
    }

    // Get message date range
    const messageStats = await this.prisma.message.aggregate({
      where: { accountId, chatId },
      _min: { timestamp: true },
      _max: { timestamp: true },
      _count: true,
    });

    const totalDetections = await this.prisma.detection.count({
      where: { accountId, Message: { chatId } },
    });

    const dataPoints: TimelineDataPoint[] = snapshots.map((s) => ({
      date: s.date.toISOString().split('T')[0],
      messageCount: s.messageCount,
      detectionCount: s.detectionCount,
      avgConfidence: s.avgConfidence,
      riskScore: s.riskScore,
      sentiment: s.sentiment,
      topics: this.parseJsonField<string[]>(s.topics, []),
      patterns: this.parseJsonField<string[]>(s.patterns, []),
    }));

    // Calculate risk trend
    const { trend, change, currentScore } = this.calculateRiskTrend(dataPoints);

    return {
      chatId,
      contactJid,
      contactName,
      dataPoints,
      currentRiskScore: currentScore,
      riskTrend: trend,
      riskChange: change,
      totalMessages: messageStats._count,
      totalDetections,
      firstMessageDate: messageStats._min.timestamp?.toISOString() ?? null,
      lastMessageDate: messageStats._max.timestamp?.toISOString() ?? null,
    };
  }

  /**
   * Get risk progression data for charts
   */
  async getRiskProgression(
    accountId: string,
    chatId: string,
    range: '7d' | '30d' | '90d' | 'all' = '30d',
  ): Promise<RiskProgressionPoint[]> {
    const rangeDate = this.getRangeStartDate(range);

    const snapshots = await this.prisma.timelineSnapshot.findMany({
      where: {
        accountId,
        chatId,
        ...(rangeDate && { date: { gte: rangeDate } }),
      },
      orderBy: { date: 'asc' },
    });

    // Get behavioral alerts for the range
    const alerts = await this.prisma.behavioralAlert.findMany({
      where: {
        accountId,
        chatId,
        ...(rangeDate && { createdAt: { gte: rangeDate } }),
      },
      select: { createdAt: true },
    });

    const alertDates = new Set(
      alerts.map((a) => a.createdAt.toISOString().split('T')[0]),
    );

    return snapshots.map((s) => {
      const dateStr = s.date.toISOString().split('T')[0];
      return {
        date: dateStr,
        riskScore: s.riskScore,
        sentiment: s.sentiment,
        hasAlert: alertDates.has(dateStr),
        hasDetection: s.detectionCount > 0,
      };
    });
  }

  /**
   * Compare multiple contacts
   */
  async compareContacts(
    accountId: string,
    chatIds: string[],
  ): Promise<ComparisonData[]> {
    const results: ComparisonData[] = [];

    for (const chatId of chatIds) {
      const snapshots = await this.prisma.timelineSnapshot.findMany({
        where: { accountId, chatId },
      });

      if (snapshots.length === 0) continue;

      const avgRiskScore =
        snapshots.reduce((sum, s) => sum + s.riskScore, 0) / snapshots.length;
      const totalMessages = snapshots.reduce((sum, s) => sum + s.messageCount, 0);
      const totalDetections = snapshots.reduce(
        (sum, s) => sum + s.detectionCount,
        0,
      );
      const detectionRate =
        totalMessages > 0 ? (totalDetections / totalMessages) * 100 : 0;

      // Calculate sentiment trend
      const sentiments = snapshots
        .filter((s) => s.sentiment !== null)
        .map((s) => s.sentiment as number);
      let sentimentTrend: 'positive' | 'negative' | 'neutral' = 'neutral';
      if (sentiments.length > 0) {
        const avgSentiment =
          sentiments.reduce((sum, s) => sum + s, 0) / sentiments.length;
        if (avgSentiment > 0.2) sentimentTrend = 'positive';
        else if (avgSentiment < -0.2) sentimentTrend = 'negative';
      }

      results.push({
        chatId,
        contactName: snapshots[0].contactName,
        avgRiskScore: Math.round(avgRiskScore * 10) / 10,
        detectionRate: Math.round(detectionRate * 10) / 10,
        sentimentTrend,
        totalMessages,
        totalDetections,
      });
    }

    // Sort by average risk score descending
    return results.sort((a, b) => b.avgRiskScore - a.avgRiskScore);
  }

  /**
   * Get top risk contacts (for dashboard widget)
   */
  async getTopRiskContacts(
    accountId: string,
    limit: number = 5,
  ): Promise<
    Array<{
      chatId: string;
      contactName: string | null;
      currentRiskScore: number;
      riskChange: number;
      trend: 'increasing' | 'decreasing' | 'stable';
    }>
  > {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    // Get latest snapshot for each chat
    const latestSnapshots = await this.prisma.$queryRaw<
      Array<{ chatId: string; contactName: string | null; riskScore: number }>
    >`
      SELECT ts.chatId, ts.contactName, ts.riskScore
      FROM TimelineSnapshot ts
      INNER JOIN (
        SELECT chatId, MAX(date) as maxDate
        FROM TimelineSnapshot
        WHERE accountId = ${accountId}
        GROUP BY chatId
      ) latest ON ts.chatId = latest.chatId AND ts.date = latest.maxDate
      WHERE ts.accountId = ${accountId}
      ORDER BY ts.riskScore DESC
      LIMIT ${limit * 2}
    `;

    const results = [];
    for (const snapshot of latestSnapshots) {
      // Get snapshots for the last 7 days for trend calculation
      const recentSnapshots = await this.prisma.timelineSnapshot.findMany({
        where: {
          accountId,
          chatId: snapshot.chatId,
          date: { gte: sevenDaysAgo },
        },
        orderBy: { date: 'asc' },
      });

      const dataPoints = recentSnapshots.map((s) => ({
        date: s.date.toISOString().split('T')[0],
        riskScore: s.riskScore,
      }));

      const { trend, change, currentScore } = this.calculateRiskTrend(
        dataPoints as TimelineDataPoint[],
      );

      results.push({
        chatId: snapshot.chatId,
        contactName: snapshot.contactName,
        currentRiskScore: currentScore,
        riskChange: change,
        trend,
      });
    }

    // Sort by risk change (biggest increases first) then by current score
    return results
      .sort((a, b) => {
        if (b.riskChange !== a.riskChange) return b.riskChange - a.riskChange;
        return b.currentRiskScore - a.currentRiskScore;
      })
      .slice(0, limit);
  }

  /**
   * Get anomalies for a chat
   */
  async getAnomalies(accountId: string, chatId?: string) {
    const where: any = { accountId };
    if (chatId) where.chatId = chatId;

    const anomalies = await this.prisma.timelineAnomaly.findMany({
      where,
      orderBy: { detectedAt: 'desc' },
    });

    return anomalies.map((a) => ({
      ...a,
      evidenceIds: this.parseJsonField<string[]>(a.evidenceIds, []),
    }));
  }

  /**
   * Update anomaly status
   */
  async updateAnomalyStatus(
    id: string,
    accountId: string,
    status: 'active' | 'acknowledged',
  ) {
    const anomaly = await this.prisma.timelineAnomaly.findFirst({
      where: { id, accountId },
    });

    if (!anomaly) return null;

    const updateData: any = { status };

    // Always set timestamp when marking as read
    if (status === 'acknowledged' && anomaly.status === 'active') {
      updateData.acknowledgedAt = new Date();
    }

    return this.prisma.timelineAnomaly.update({
      where: { id },
      data: updateData,
    });
  }

  /**
   * Helper: Get start date for range
   */
  private getRangeStartDate(range: '7d' | '30d' | '90d' | 'all'): Date | null {
    if (range === 'all') return null;

    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    const date = new Date();
    date.setDate(date.getDate() - days);
    date.setHours(0, 0, 0, 0);
    return date;
  }

  /**
   * Helper: Calculate risk trend from data points
   */
  private calculateRiskTrend(
    dataPoints: Array<{ riskScore: number }>,
  ): {
    trend: 'increasing' | 'decreasing' | 'stable';
    change: number;
    currentScore: number;
  } {
    if (dataPoints.length === 0) {
      return { trend: 'stable', change: 0, currentScore: 0 };
    }

    const currentScore = dataPoints[dataPoints.length - 1].riskScore;

    if (dataPoints.length < 2) {
      return { trend: 'stable', change: 0, currentScore };
    }

    // Compare first half average to second half average
    const midpoint = Math.floor(dataPoints.length / 2);
    const firstHalf = dataPoints.slice(0, midpoint);
    const secondHalf = dataPoints.slice(midpoint);

    const firstAvg =
      firstHalf.reduce((sum, d) => sum + d.riskScore, 0) / firstHalf.length;
    const secondAvg =
      secondHalf.reduce((sum, d) => sum + d.riskScore, 0) / secondHalf.length;

    const change = Math.round((secondAvg - firstAvg) * 10) / 10;

    let trend: 'increasing' | 'decreasing' | 'stable' = 'stable';
    if (change > 5) trend = 'increasing';
    else if (change < -5) trend = 'decreasing';

    return { trend, change, currentScore };
  }

  /**
   * Helper: Parse JSON field safely
   */
  private parseJsonField<T>(value: string | null | undefined, defaultValue: T): T {
    if (!value) return defaultValue;
    try {
      return JSON.parse(value);
    } catch {
      return defaultValue;
    }
  }
}
