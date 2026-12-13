import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { getDefaultEnabledCategoriesString } from '../shared/prisma-types';

@Injectable()
export class SeedService {
  constructor(private prisma: PrismaService) {}

  async seedDefaultConfig() {
    // Get the first user's first account to seed config for
    const account = await this.prisma.whatsAppAccount.findFirst();

    if (!account) {
      console.log('No accounts found, skipping AppConfig seed. Create an account first.');
      return;
    }

    // Check if config already exists for this account
    const existingConfig = await this.prisma.appConfig.findUnique({
      where: { accountId: account.id },
    });

    if (existingConfig) {
      console.log(`AppConfig already exists for account ${account.id}, skipping seed`);
      return;
    }

    // Create default configuration for this account.
    // Use the shared helper so the default set stays in sync with HarmCategory.
    await this.prisma.appConfig.create({
      data: {
        accountId: account.id,
        alertRecipient: '', // Will be set by user
        confidenceThreshold: 70,
        enabledCategories: getDefaultEnabledCategoriesString(),
        maxForwardsPerHour: 10,
        contextMessageCount: 20,
        retentionDays: 15,
        updatedAt: new Date(),
      },
    });

    console.log(`Default AppConfig created successfully for account ${account.id}`);
  }
}

