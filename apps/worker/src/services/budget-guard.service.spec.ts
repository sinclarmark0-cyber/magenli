import { Test, TestingModule } from '@nestjs/testing';
import {
  BudgetGuardService,
  BudgetExceededError,
  isBudgetExceededError,
  withBudgetGuard,
} from './budget-guard.service';
import { PrismaService } from '../database/prisma.service';

describe('BudgetGuardService', () => {
  let service: BudgetGuardService;
  let upsertMock: jest.Mock;
  let updateManyMock: jest.Mock;
  let messageUpdateManyMock: jest.Mock;

  beforeEach(async () => {
    upsertMock = jest.fn();
    updateManyMock = jest.fn();
    messageUpdateManyMock = jest.fn().mockResolvedValue({ count: 0 });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BudgetGuardService,
        {
          provide: PrismaService,
          useValue: {
            budgetState: {
              upsert: upsertMock,
              updateMany: updateManyMock,
            },
            message: {
              updateMany: messageUpdateManyMock,
            },
          },
        },
      ],
    }).compile();

    service = module.get<BudgetGuardService>(BudgetGuardService);
  });

  describe('recordOverBudget', () => {
    it('upserts the singleton row with overBudget=true', async () => {
      upsertMock.mockResolvedValue({});

      await service.recordOverBudget();

      expect(upsertMock).toHaveBeenCalledTimes(1);
      expect(upsertMock).toHaveBeenCalledWith({
        where: { id: 1 },
        create: { id: 1, overBudget: true, lastReason: 'budget_exceeded' },
        update: { overBudget: true, lastReason: 'budget_exceeded' },
      });
    });

    it('swallows DB errors so processing keeps running', async () => {
      upsertMock.mockRejectedValue(new Error('db locked'));

      await expect(service.recordOverBudget()).resolves.toBeUndefined();
    });
  });

  describe('recordSuccess', () => {
    it('flips overBudget=false ONLY when currently true', async () => {
      updateManyMock.mockResolvedValue({ count: 1 });

      await service.recordSuccess();

      expect(updateManyMock).toHaveBeenCalledTimes(1);
      expect(updateManyMock).toHaveBeenCalledWith({
        where: { id: 1, overBudget: true },
        data: { overBudget: false, lastReason: null },
      });
    });

    it('is a no-op write when row already shows not-over-budget (count=0)', async () => {
      updateManyMock.mockResolvedValue({ count: 0 });

      await service.recordSuccess();

      expect(updateManyMock).toHaveBeenCalledTimes(1);
    });

    it('swallows DB errors', async () => {
      updateManyMock.mockRejectedValue(new Error('db locked'));

      await expect(service.recordSuccess()).resolves.toBeUndefined();
    });

    it('backfills budget-failed messages on the over-budget → ok transition', async () => {
      updateManyMock.mockResolvedValue({ count: 1 });
      messageUpdateManyMock.mockResolvedValue({ count: 3 });

      await service.recordSuccess();

      expect(messageUpdateManyMock).toHaveBeenCalledTimes(1);
      expect(messageUpdateManyMock).toHaveBeenCalledWith({
        where: { isAnalyzed: true, failureReason: 'budget_exceeded' },
        data: { isAnalyzed: false, failureReason: null },
      });
    });

    it('does NOT touch messages when there was no transition (count=0)', async () => {
      updateManyMock.mockResolvedValue({ count: 0 });

      await service.recordSuccess();

      expect(messageUpdateManyMock).not.toHaveBeenCalled();
    });

    it('swallows message-backfill DB errors (BudgetState already cleared)', async () => {
      updateManyMock.mockResolvedValue({ count: 1 });
      messageUpdateManyMock.mockRejectedValue(new Error('db locked'));

      await expect(service.recordSuccess()).resolves.toBeUndefined();
    });
  });
});

describe('isBudgetExceededError', () => {
  it('returns true for BudgetExceededError instances', () => {
    expect(isBudgetExceededError(new BudgetExceededError())).toBe(true);
  });

  it('returns false for plain errors and look-alike objects', () => {
    expect(isBudgetExceededError(new Error('boom'))).toBe(false);
    expect(isBudgetExceededError({ status: 429, message: 'rate limit' })).toBe(false);
    // Plain objects with a coincidentally-named flag must not match — that's
    // the collision risk the duck-typed check used to allow.
    expect(isBudgetExceededError({ isBudgetExceeded: true })).toBe(false);
    expect(isBudgetExceededError(null)).toBe(false);
    expect(isBudgetExceededError(undefined)).toBe(false);
  });
});

describe('withBudgetGuard', () => {
  it('rethrows a budget-keyed 429 as BudgetExceededError', async () => {
    const err = { status: 429, message: 'ExceededBudget: max_budget reached' };

    await expect(
      withBudgetGuard(() => Promise.reject(err)),
    ).rejects.toBeInstanceOf(BudgetExceededError);
  });

  it('passes through non-budget 429s unchanged', async () => {
    const err = { status: 429, message: 'rate_limit_exceeded on model X' };

    await expect(withBudgetGuard(() => Promise.reject(err))).rejects.toBe(err);
  });

  it('returns the resolved value for successful calls', async () => {
    const result = await withBudgetGuard(() => Promise.resolve('ok'));
    expect(result).toBe('ok');
  });
});
