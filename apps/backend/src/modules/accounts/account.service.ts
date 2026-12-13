import { Injectable, Logger, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { ProfilePictureStorageService } from '../profile-picture-storage/profile-picture-storage.service';
import { ContactCacheService } from '../whatsapp/contact-cache.service';
import { getDefaultEnabledCategoriesString } from '../../shared/prisma-types';

export interface CreateAccountDto {
  name: string;
}

export interface UpdateAccountDto {
  name?: string;
  phoneNumber?: string;
}

@Injectable()
export class WhatsAppAccountService {
  private readonly logger = new Logger(WhatsAppAccountService.name);

  constructor(
    private prisma: PrismaService,
    private profilePictureStorage: ProfilePictureStorageService,
    private contactCache: ContactCacheService,
  ) {}

  /**
   * List all active WhatsApp accounts for E2E detection.
   */
  async listActiveAccounts() {
    return this.prisma.whatsAppAccount.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, phoneNumber: true },
    });
  }

  /**
   * Get all WhatsApp accounts for a user
   */
  async getAccountsForUser(userId: string) {
    return this.prisma.whatsAppAccount.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        userId: true,
        name: true,
        phoneNumber: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  /**
   * Get a specific account by ID
   */
  async getAccount(accountId: string) {
    const account = await this.prisma.whatsAppAccount.findUnique({
      where: { id: accountId },
    });

    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }

    return account;
  }

  /**
   * Create a new WhatsApp account for a user.
   * @param defaultAlertEmail - Optional email to pre-fill as the alert recipient
   *                            for harmful-message notifications.
   */
  async createAccount(
    userId: string,
    data: CreateAccountDto,
    defaultAlertEmail?: string,
  ) {
    // Validate account limit (max 3 per user)
    const count = await this.countUserAccounts(userId);
    if (count >= 3) {
      throw new BadRequestException('Maximum 3 accounts allowed per user');
    }

    // Validate name
    if (!data.name || data.name.trim().length === 0) {
      throw new BadRequestException('Account name is required');
    }

    if (data.name.length > 50) {
      throw new BadRequestException('Account name must be 50 characters or less');
    }

    try {
      const account = await this.prisma.whatsAppAccount.create({
        data: {
          userId,
          name: data.name.trim(),
          updatedAt: new Date(),
          AppConfig: {
            create: {
              alertRecipient: '',
              alertEmail: defaultAlertEmail || null,
              confidenceThreshold: 70,
              enabledCategories: getDefaultEnabledCategoriesString(),
              maxForwardsPerHour: 10,
              contextMessageCount: 20,
              retentionDays: 15,
              updatedAt: new Date(),
            },
          },
        },
      });

      this.logger.log(`Created account ${account.id} (${account.name}) for user ${userId}`);
      return account;
    } catch (error: any) {
      if (error.code === 'P2002') {
        // Unique constraint violation - duplicate name
        throw new BadRequestException(`An account with the name "${data.name}" already exists`);
      }
      throw error;
    }
  }

  /**
   * Update an account
   */
  async updateAccount(accountId: string, data: UpdateAccountDto) {
    // Validate name if provided
    if (data.name !== undefined) {
      if (!data.name || data.name.trim().length === 0) {
        throw new BadRequestException('Account name cannot be empty');
      }
      if (data.name.length > 50) {
        throw new BadRequestException('Account name must be 50 characters or less');
      }
    }

    try {
      const account = await this.prisma.whatsAppAccount.update({
        where: { id: accountId },
        data: {
          ...(data.name !== undefined && { name: data.name.trim() }),
          ...(data.phoneNumber !== undefined && { phoneNumber: data.phoneNumber }),
          updatedAt: new Date(),
        },
      });

      this.logger.log(`Updated account ${accountId}: ${JSON.stringify(data)}`);
      return account;
    } catch (error: any) {
      if (error.code === 'P2025') {
        throw new NotFoundException(`Account ${accountId} not found`);
      }
      if (error.code === 'P2002') {
        throw new BadRequestException(`An account with the name "${data.name}" already exists`);
      }
      throw error;
    }
  }

  /**
   * Delete an account and all associated data
   * This will cascade delete: messages, detections, session, config, etc.
   */
  async deleteAccount(accountId: string) {
    try {
      // Delete profile picture files first - the DB rows cascade with the
      // account, but the files on disk would otherwise be orphaned forever
      // (they are excluded from the periodic media cleanup).
      await this.profilePictureStorage.deleteAllForAccount(accountId).catch((e: any) => {
        this.logger.warn(`Failed to delete profile picture files for account ${accountId}: ${e.message}`);
      });

      await this.contactCache.clearAccountCache(accountId).catch((error: any) => {
        this.logger.warn(`Failed to clear contact cache for account ${accountId}: ${error.message}`);
      });

      await this.prisma.whatsAppAccount.delete({
        where: { id: accountId },
      });

      this.logger.log(`Deleted account ${accountId} and all associated data`);
    } catch (error: any) {
      if (error.code === 'P2025') {
        throw new NotFoundException(`Account ${accountId} not found`);
      }
      throw error;
    }
  }

  /**
   * Validate that an account belongs to a specific user
   * @throws ForbiddenException if account doesn't belong to user
   */
  async validateOwnership(userId: string, accountId: string): Promise<void> {
    const account = await this.prisma.whatsAppAccount.findUnique({
      where: { id: accountId },
      select: { userId: true },
    });

    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }

    if (account.userId !== userId) {
      throw new ForbiddenException('You do not have access to this account');
    }
  }

  /**
   * Count the number of accounts for a user
   */
  async countUserAccounts(userId: string): Promise<number> {
    return this.prisma.whatsAppAccount.count({
      where: { userId },
    });
  }

  /**
   * Update phone number after WhatsApp connection is established
   */
  async updatePhoneNumber(accountId: string, phoneNumber: string) {
    return this.prisma.whatsAppAccount.update({
      where: { id: accountId },
      data: {
        phoneNumber,
        updatedAt: new Date(),
      },
    });
  }
}
