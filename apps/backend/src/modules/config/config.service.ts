import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  HarmCategory,
  serializeCategories,
  deserializeCategories,
  getDefaultEnabledCategoriesString
} from '../../shared/prisma-types';
import { Language } from '../../types/language.types';
import { decrypt, encrypt } from '@magenli/shared';
import { EmailService } from '../email/email.service';

/**
 * Categories that were introduced after the initial release. When an existing
 * account's stored `enabledCategories` does not include one of these, we
 * transparently add it on read so the new feature is opted-in by default
 * (still toggleable via Settings). Avoids needing a one-off migration script.
 */
const NEW_DEFAULT_CATEGORIES: HarmCategory[] = [HarmCategory.RUDE_DISRESPECTFUL];
import { MAX_HISTORY_MESSAGES_FOR_ANALYSIS } from '@magenli/shared';

/**
 * Configuration with parsed arrays exposed to the client.
 * Note: Per-account API keys are deprecated — all AI requests use the server-level OpenRouter key.
 */
export interface AppConfigForClient {
  id: string;
  accountId: string;
  alertRecipient: string;
  alertEmail: string | null;
  gmailSenderEmail: string | null;
  gmailAppPasswordSet: boolean;
  forwardVideos: boolean;
  autoDeleteHarmful: boolean;
  autoDeleteThreshold: number;
  confidenceThreshold: number;
  enabledCategories: HarmCategory[];
  maxForwardsPerHour: number;
  contextMessageCount: number;
  retentionDays: number;
  notifyOnWhatsappDisconnect: boolean;
  privacyMode: boolean;
  excludedContacts: string[];
  excludedGroups: string[];
  skipChannels: boolean;
  enableChatInsights: boolean;
  chatInsightsSchedule: string;
  maxHistoryMessages: number;
  enableEmailAlerts: boolean;  // Toggle email alerts independently
  enablePushAlerts: boolean;   // Toggle push alerts independently
  enableBehavioralAlerts: boolean;  // Toggle behavioral alerts
  behavioralAlertSchedule: string;  // 'daily' | 'weekly'
  behavioralAlertMinMessages: number;  // Minimum messages for behavioral analysis
  language: Language;  // UI language: 'en' | 'he' | 'ru'
  createdAt: Date;
  updatedAt: Date;
}

export interface UpdateConfigDto {
  alertRecipient?: string;
  alertEmail?: string;
  gmailSenderEmail?: string | null;
  gmailAppPassword?: string | null;
  confidenceThreshold?: number;
  enabledCategories?: HarmCategory[];
  maxForwardsPerHour?: number;
  contextMessageCount?: number;
  retentionDays?: number;
  forwardVideos?: boolean;
  autoDeleteHarmful?: boolean;
  autoDeleteThreshold?: number;
  notifyOnWhatsappDisconnect?: boolean;
  privacyMode?: boolean;
  excludedContacts?: string[]; // Array of contact names to exclude from monitoring
  excludedGroups?: string[]; // Array of group names to exclude from monitoring
  skipChannels?: boolean; // Skip messages from WhatsApp Channels/Newsletters
  enableChatInsights?: boolean;
  chatInsightsSchedule?: string; // 'hourly' | 'daily' | 'weekly'
  maxHistoryMessages?: number;
  enableEmailAlerts?: boolean; // Toggle email alerts independently
  enablePushAlerts?: boolean;  // Toggle push alerts independently
  enableBehavioralAlerts?: boolean;  // Toggle behavioral alerts
  behavioralAlertSchedule?: string;  // 'daily' | 'weekly'
  behavioralAlertMinMessages?: number;  // Minimum messages for behavioral analysis
  language?: Language;  // UI language: 'en' | 'he' | 'ru'
}

function clampMaxHistoryMessages(value: number): number {
  return Math.min(Math.max(value, 50), MAX_HISTORY_MESSAGES_FOR_ANALYSIS);
}

@Injectable()
export class ConfigService {
  private readonly logger = new Logger(ConfigService.name);

  constructor(
    private prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  /**
   * Get the account owner's email to use as the default alert recipient.
   * Returns null if the account or user has no email, and a flag indicating
   * whether the account exists at all.
   */
  private async getAccountDefaultAlertEmail(
    accountId: string,
  ): Promise<{ email: string | null; accountExists: boolean }> {
    const account = await this.prisma.whatsAppAccount.findUnique({
      where: { id: accountId },
      include: { User: { select: { email: true } } },
    });
    return {
      email: account?.User?.email ?? null,
      accountExists: !!account,
    };
  }

  /**
   * Get application configuration for a specific account
   * @param accountId The account ID to get configuration for
   */
  async getConfig(accountId: string): Promise<AppConfigForClient> {
    let config = await this.prisma.appConfig.findUnique({
      where: { accountId },
    });

    // Create default config if it doesn't exist
    if (!config) {
      const { email: defaultAlertEmail, accountExists } =
        await this.getAccountDefaultAlertEmail(accountId);

      if (!accountExists) {
        throw new NotFoundException(`Account ${accountId} not found`);
      }

      config = await this.prisma.appConfig.create({
        data: {
          accountId,
          alertRecipient: '',
          alertEmail: defaultAlertEmail,
          forwardVideos: false,
          confidenceThreshold: 70,
          enabledCategories: getDefaultEnabledCategoriesString(),
          maxForwardsPerHour: 10,
          contextMessageCount: 20,
          retentionDays: 15,
          updatedAt: new Date(),
        },
      });
      this.logger.log(`Created default application configuration for account ${accountId}`);
    } else {
      // Backfill: if any newly-introduced default categories are missing from the
      // stored list, append them transparently so existing accounts opt in.
      const stored = deserializeCategories(config.enabledCategories);
      const missing = NEW_DEFAULT_CATEGORIES.filter((c) => !stored.includes(c));
      if (missing.length > 0) {
        const updated = [...stored, ...missing];
        config = await this.prisma.appConfig.update({
          where: { accountId },
          data: { enabledCategories: serializeCategories(updated) },
        });
        this.logger.log(
          `Backfilled enabledCategories for account ${accountId} with: ${missing.join(', ')}`,
        );
      }
    }

    // Deserialize enabledCategories from JSON string and prepare response
    const configForClient: AppConfigForClient = {
      id: config.id,
      accountId: config.accountId,
      alertRecipient: config.alertRecipient,
      alertEmail: config.alertEmail,
      gmailSenderEmail: config.gmailSenderEmail,
      gmailAppPasswordSet: !!config.gmailAppPasswordEnc,
      forwardVideos: config.forwardVideos,
      autoDeleteHarmful: config.autoDeleteHarmful,
      autoDeleteThreshold: config.autoDeleteThreshold,
      confidenceThreshold: config.confidenceThreshold,
      enabledCategories: deserializeCategories(config.enabledCategories),
      maxForwardsPerHour: config.maxForwardsPerHour,
      contextMessageCount: config.contextMessageCount,
      retentionDays: config.retentionDays,
      notifyOnWhatsappDisconnect: config.notifyOnWhatsappDisconnect,
      privacyMode: config.privacyMode,
      excludedContacts: JSON.parse(config.excludedContacts || '[]') as string[],
      excludedGroups: JSON.parse(config.excludedGroups || '[]') as string[],
      skipChannels: config.skipChannels,
      enableChatInsights: config.enableChatInsights,
      chatInsightsSchedule: config.chatInsightsSchedule,
      maxHistoryMessages: clampMaxHistoryMessages(config.maxHistoryMessages),
      enableEmailAlerts: config.enableEmailAlerts,
      enablePushAlerts: config.enablePushAlerts,
      enableBehavioralAlerts: config.enableBehavioralAlerts,
      behavioralAlertSchedule: config.behavioralAlertSchedule,
      behavioralAlertMinMessages: config.behavioralAlertMinMessages,
      language: (config.language || 'en') as Language,
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    };

    return configForClient;
  }

  /**
   * Update application configuration for a specific account
   * @param accountId The account ID to update configuration for
   * @param data The configuration data to update
   */
  async updateConfig(accountId: string, data: UpdateConfigDto): Promise<AppConfigForClient> {
    // Prepare update data - use Record for dynamic properties
    const updateData: Record<string, unknown> = {};

    // Copy all fields to updateData
    if (data.alertRecipient !== undefined) updateData.alertRecipient = data.alertRecipient;
    if (data.alertEmail !== undefined) updateData.alertEmail = data.alertEmail;
    if (data.confidenceThreshold !== undefined) updateData.confidenceThreshold = data.confidenceThreshold;
    if (data.enabledCategories !== undefined) updateData.enabledCategories = data.enabledCategories;
    if (data.maxForwardsPerHour !== undefined) updateData.maxForwardsPerHour = data.maxForwardsPerHour;
    if (data.contextMessageCount !== undefined) updateData.contextMessageCount = data.contextMessageCount;
    if (data.retentionDays !== undefined) updateData.retentionDays = data.retentionDays;
    if (data.forwardVideos !== undefined) updateData.forwardVideos = data.forwardVideos;
    if (data.autoDeleteHarmful !== undefined) updateData.autoDeleteHarmful = data.autoDeleteHarmful;
    if (data.autoDeleteThreshold !== undefined) updateData.autoDeleteThreshold = data.autoDeleteThreshold;
    if (data.notifyOnWhatsappDisconnect !== undefined) updateData.notifyOnWhatsappDisconnect = data.notifyOnWhatsappDisconnect;
    if (data.privacyMode !== undefined) updateData.privacyMode = data.privacyMode;
    if (data.excludedContacts !== undefined) updateData.excludedContacts = data.excludedContacts;
    if (data.excludedGroups !== undefined) updateData.excludedGroups = data.excludedGroups;
    if (data.skipChannels !== undefined) updateData.skipChannels = data.skipChannels;
    if (data.enableChatInsights !== undefined) updateData.enableChatInsights = data.enableChatInsights;
    if (data.chatInsightsSchedule !== undefined) updateData.chatInsightsSchedule = data.chatInsightsSchedule;
    if (data.maxHistoryMessages !== undefined) {
      updateData.maxHistoryMessages = clampMaxHistoryMessages(data.maxHistoryMessages);
    }
    if (data.enableEmailAlerts !== undefined) updateData.enableEmailAlerts = data.enableEmailAlerts;
    if (data.enablePushAlerts !== undefined) updateData.enablePushAlerts = data.enablePushAlerts;
    if (data.enableBehavioralAlerts !== undefined) updateData.enableBehavioralAlerts = data.enableBehavioralAlerts;
    if (data.behavioralAlertSchedule !== undefined) updateData.behavioralAlertSchedule = data.behavioralAlertSchedule;
    if (data.behavioralAlertMinMessages !== undefined) updateData.behavioralAlertMinMessages = data.behavioralAlertMinMessages;
    if (data.language !== undefined) updateData.language = data.language;

    if (data.gmailSenderEmail !== undefined || data.gmailAppPassword !== undefined) {
      await this.applyGmailCredentialUpdates(accountId, data, updateData);
    }

    updateData.updatedAt = new Date();

    // Serialize enabledCategories if provided
    if (data.enabledCategories) {
      updateData.enabledCategories = serializeCategories(data.enabledCategories);
    }

    // Serialize excludedContacts and excludedGroups if provided
    if (data.excludedContacts) {
      updateData.excludedContacts = JSON.stringify(data.excludedContacts);
    }
    if (data.excludedGroups) {
      updateData.excludedGroups = JSON.stringify(data.excludedGroups);
    }

    const config = await this.prisma.appConfig.upsert({
      where: { accountId },
      update: updateData,
      create: {
        accountId,
        alertRecipient: data.alertRecipient || '',
        gmailSenderEmail: (updateData.gmailSenderEmail as string | null) ?? null,
        gmailAppPasswordEnc: (updateData.gmailAppPasswordEnc as string | null) ?? null,
        useGmailSender: (updateData.useGmailSender as boolean) ?? false,
        confidenceThreshold: data.confidenceThreshold ?? 70,
        enabledCategories: data.enabledCategories
          ? serializeCategories(data.enabledCategories)
          : getDefaultEnabledCategoriesString(),
        maxForwardsPerHour: data.maxForwardsPerHour ?? 10,
        contextMessageCount: data.contextMessageCount ?? 20,
        retentionDays: data.retentionDays ?? 15,
        forwardVideos: data.forwardVideos ?? false,
        autoDeleteHarmful: data.autoDeleteHarmful ?? false,
        autoDeleteThreshold: data.autoDeleteThreshold ?? 85,
        notifyOnWhatsappDisconnect: data.notifyOnWhatsappDisconnect ?? true,
        privacyMode: data.privacyMode ?? false,
        enableChatInsights: data.enableChatInsights ?? false,
        chatInsightsSchedule: data.chatInsightsSchedule ?? 'daily',
        maxHistoryMessages: clampMaxHistoryMessages(data.maxHistoryMessages ?? 300),
        enableEmailAlerts: data.enableEmailAlerts ?? true,
        enablePushAlerts: data.enablePushAlerts ?? true,
        enableBehavioralAlerts: data.enableBehavioralAlerts ?? false,
        behavioralAlertSchedule: data.behavioralAlertSchedule ?? 'weekly',
        behavioralAlertMinMessages: data.behavioralAlertMinMessages ?? 20,
        language: data.language || 'en',
        updatedAt: new Date(),
      },
    });

    this.logger.log(`Updated application configuration for account ${accountId}`);

    // Deserialize and prepare response
    const configForClient: AppConfigForClient = {
      id: config.id,
      accountId: config.accountId,
      alertRecipient: config.alertRecipient,
      alertEmail: config.alertEmail,
      gmailSenderEmail: config.gmailSenderEmail,
      gmailAppPasswordSet: !!config.gmailAppPasswordEnc,
      forwardVideos: config.forwardVideos,
      autoDeleteHarmful: config.autoDeleteHarmful,
      autoDeleteThreshold: config.autoDeleteThreshold,
      confidenceThreshold: config.confidenceThreshold,
      enabledCategories: deserializeCategories(config.enabledCategories),
      maxForwardsPerHour: config.maxForwardsPerHour,
      contextMessageCount: config.contextMessageCount,
      retentionDays: config.retentionDays,
      notifyOnWhatsappDisconnect: config.notifyOnWhatsappDisconnect,
      privacyMode: config.privacyMode,
      excludedContacts: JSON.parse(config.excludedContacts || '[]') as string[],
      excludedGroups: JSON.parse(config.excludedGroups || '[]') as string[],
      skipChannels: config.skipChannels,
      enableChatInsights: config.enableChatInsights,
      chatInsightsSchedule: config.chatInsightsSchedule,
      maxHistoryMessages: clampMaxHistoryMessages(config.maxHistoryMessages),
      enableEmailAlerts: config.enableEmailAlerts,
      enablePushAlerts: config.enablePushAlerts,
      enableBehavioralAlerts: config.enableBehavioralAlerts,
      behavioralAlertSchedule: config.behavioralAlertSchedule,
      behavioralAlertMinMessages: config.behavioralAlertMinMessages,
      language: (config.language || 'en') as Language,
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    };

    return configForClient;
  }

  private async applyGmailCredentialUpdates(
    accountId: string,
    data: UpdateConfigDto,
    updateData: Record<string, unknown>,
  ): Promise<void> {
    const existing = await this.prisma.appConfig.findUnique({
      where: { accountId },
      select: { gmailSenderEmail: true, gmailAppPasswordEnc: true },
    });

    let senderEmail = existing?.gmailSenderEmail ?? null;
    let passwordEnc = existing?.gmailAppPasswordEnc ?? null;

    if (data.gmailSenderEmail !== undefined) {
      const normalized = data.gmailSenderEmail?.trim().toLowerCase() || '';
      if (normalized && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
        throw new BadRequestException('Invalid Gmail sender email address');
      }
      senderEmail = normalized || null;
      updateData.gmailSenderEmail = senderEmail;
      if (!senderEmail) {
        passwordEnc = null;
        updateData.gmailAppPasswordEnc = null;
      }
    }

    if (data.gmailAppPassword !== undefined && senderEmail) {
      const normalizedPassword =
        data.gmailAppPassword?.replace(/[\s-]+/g, '').toLowerCase() || '';
      if (normalizedPassword && normalizedPassword.length < 16) {
        throw new BadRequestException('Gmail app password must be at least 16 characters');
      }
      passwordEnc = normalizedPassword ? encrypt(normalizedPassword) : null;
      updateData.gmailAppPasswordEnc = passwordEnc;
    }

    updateData.useGmailSender = !!senderEmail && !!passwordEnc;
    if (senderEmail && passwordEnc) {
      await this.emailService.verifyGmailCredentials(senderEmail, decrypt(passwordEnc));
    }
  }
}
