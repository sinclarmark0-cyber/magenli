import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { WhatsAppManagerService } from '../modules/whatsapp/whatsapp-manager.service';

@Injectable()
export class UserService {
  constructor(
    private prisma: PrismaService,
    @Inject(forwardRef(() => WhatsAppManagerService))
    private whatsappManager: WhatsAppManagerService,
  ) {}

  async updateLanguage(userId: string, language: string) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { language },
      select: { id: true, username: true, email: true, language: true },
    });
  }

  async deleteUser(userId: string): Promise<{ message: string }> {
    // 1. Get all user's WhatsApp accounts
    const accounts = await this.prisma.whatsAppAccount.findMany({
      where: { userId },
    });

    // 2. Disconnect all WhatsApp sessions
    for (const account of accounts) {
      try {
        await this.whatsappManager.disconnectAccount(account.id);
      } catch (error: any) {
        // Log but don't fail - continue with other accounts
        console.error(`Failed to disconnect account ${account.id}: ${error.message}`);
      }
    }

    // 3. Delete user - Prisma cascades will automatically delete:
    // - All WhatsAppAccounts
    // - All Messages, Detections, ForwardLogs, VideoForwards
    // - All WhatsAppSessions
    // - All AppConfigs
    // - All PushSubscriptions
    await this.prisma.user.delete({
      where: { id: userId },
    });

    return { message: 'Account deleted successfully' };
  }
}
