import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { AppConfig } from '@prisma/client';
import {
  HarmCategory,
  deserializeCategories,
  serializeCategories,
  getDefaultEnabledCategoriesString,
} from '../shared/prisma-types';

interface CachedConfig {
  config: AppConfig;
  timestamp: number;
}

/**
 * Categories that were introduced after the initial release. When an existing
 * account's stored `enabledCategories` does not include one of these, we
 * transparently add it on read so the new feature is opted-in by default
 * (still toggleable via Settings). Mirrors the backend ConfigService backfill.
 */
const NEW_DEFAULT_CATEGORIES: HarmCategory[] = [HarmCategory.RUDE_DISRESPECTFUL];

@Injectable()
export class ConfigService {
  private readonly logger = new Logger(ConfigService.name);
  private configCache: Map<string, CachedConfig> = new Map();
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  constructor(private prisma: PrismaService) {}

  /**
   * Get application configuration for an account (with caching)
   */
  async getConfig(accountId: string): Promise<AppConfig> {
    const now = Date.now();
    const cached = this.configCache.get(accountId);

    // Return cached config if still valid
    if (cached && (now - cached.timestamp) < this.CACHE_TTL) {
      return cached.config;
    }

    try {
      // Try to get existing config for account
      let config = await this.prisma.appConfig.findUnique({
        where: { accountId },
      });

      // Create default config if it doesn't exist
      if (!config) {
        this.logger.log(`No config found for account ${accountId}, creating default configuration`);
        config = await this.createDefaultConfig(accountId);
      } else {
        // Backfill: ensure newly-introduced default categories are present in
        // the stored list. Keeps existing accounts opted-in to new categories.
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

      // Update cache
      this.configCache.set(accountId, {
        config,
        timestamp: now,
      });

      return config;
    } catch (error) {
      this.logger.error(`Error fetching config for account ${accountId}: ${error.message}`, error.stack);

      // Return cached config if available, even if expired
      if (cached) {
        this.logger.warn(`Using expired cached config for account ${accountId} due to fetch error`);
        return cached.config;
      }

      // Last resort: throw error
      throw error;
    }
  }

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
   * Create default configuration for an account
   */
  private async createDefaultConfig(accountId: string): Promise<AppConfig> {
    const { email: defaultAlertEmail, accountExists } =
      await this.getAccountDefaultAlertEmail(accountId);

    if (!accountExists) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }

    return await this.prisma.appConfig.create({
      data: {
        Account: {
          connect: { id: accountId },
        },
        alertRecipient: '', // Must be set by user
        alertEmail: defaultAlertEmail,
        confidenceThreshold: 70,
        enabledCategories: getDefaultEnabledCategoriesString(),
        maxForwardsPerHour: 10,
        contextMessageCount: 20,
        retentionDays: 15,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * Invalidate cache for an account (call this when config is updated)
   */
  invalidateCache(accountId: string): void {
    this.configCache.delete(accountId);
    this.logger.log(`Config cache invalidated for account ${accountId}`);
  }

  /**
   * Invalidate all caches
   */
  invalidateAllCaches(): void {
    this.configCache.clear();
    this.logger.log('All config caches invalidated');
  }

  /**
   * Check if a category is enabled for an account
   */
  async isCategoryEnabled(accountId: string, category: HarmCategory): Promise<boolean> {
    const config = await this.getConfig(accountId);
    return config.enabledCategories.includes(category);
  }

  /**
   * Check if confidence meets threshold for an account
   */
  async meetsConfidenceThreshold(accountId: string, confidence: number): Promise<boolean> {
    const config = await this.getConfig(accountId);
    return confidence >= config.confidenceThreshold;
  }
}

