import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { PrismaService } from '../../database/prisma.service';

@Controller('budget')
@UseGuards(JwtAuthGuard)
export class BudgetController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('status')
  async getStatus() {
    const state = await this.prisma.budgetState.findUnique({ where: { id: 1 } });
    return {
      overBudget: state?.overBudget ?? false,
      reason: state?.lastReason ?? null,
      changedAt: state?.changedAt ?? null,
    };
  }
}
