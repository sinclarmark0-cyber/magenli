/**
 * behavioral-report.service.spec.ts
 *
 * Test suite for BehavioralReportService.
 *
 * Uses Option B: a stateful in-memory mock that faithfully simulates the CAS
 * semantics of the real DB (digestClaimedAt null check in updateMany).
 *
 * T1  — first-time send sets digestClaimedAt + digestSentAt
 * T3  — concurrent ticks produce exactly one email (CAS race)
 * T10 — send-once policy: re-running analysis does not re-notify
 */

import { Test, TestingModule } from '@nestjs/testing';
import { BehavioralReportService } from './behavioral-report.service';
import { BehavioralAlertProcessorService } from '../processors/behavioral-alert-processor.service';
import { PrismaService } from '../database/prisma.service';

// ---------------------------------------------------------------------------
// Shared alert store (reset in beforeEach)
// ---------------------------------------------------------------------------

let alertStore: any[] = [];
let accountStore: any[] = [];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeAlert(
  overrides: Partial<{
    accountId: string;
    chatId: string;
    pattern: string;
    severity: number;
  }> = {},
) {
  return {
    id: `alert-${Math.random().toString(36).slice(2)}`,
    accountId: 'acc-1',
    chatId: 'chat-1',
    contactJid: 'jid-1',
    contactName: 'Friend',
    pattern: 'CONTROLLING',
    severity: 5,
    summary: 'baseline summary',
    evidence: JSON.stringify(mockEvidence()),
    overallRisk: 'medium',
    timeframeStart: new Date('2026-05-01'),
    timeframeEnd: new Date('2026-05-07'),
    status: 'active',
    triggeredBy: 'schedule:weekly',
    digestClaimedAt: null,
    digestSentAt: null,
    acknowledgedAt: null,
    promptVersion: null,
    triggeringMessageId: null,
    triggeringConfidence: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function mockMessages() {
  return [
    {
      id: 'msg-1',
      senderId: 'jid-1',
      senderName: 'Friend',
      fromMe: false,
      timestamp: new Date().toISOString(),
      content: 'baseline message',
      type: 'text',
      chatType: 'individual',
    },
  ];
}

function mockEvidence() {
  return [{ text: 'baseline message', sender: 'Friend', timestamp: new Date().toISOString() }];
}

// ---------------------------------------------------------------------------
// WHERE clause matcher for the CAS mock
// ---------------------------------------------------------------------------

function matchesFieldCondition(fieldValue: any, condition: any): boolean {
  // Plain null: strict equality
  if (condition === null) return fieldValue === null;

  // Object operator form: { not, lt, gt, gte, lte, in, ... }
  if (typeof condition === 'object' && condition !== null && !(condition instanceof Date)) {
    // Guard: fail loudly on unknown operators so future tests don't get silent false-passes.
    const knownOps = new Set(['not', 'lt', 'gt', 'gte', 'lte', 'in']);
    const unknownKeys = Object.keys(condition).filter((k) => !knownOps.has(k));
    if (unknownKeys.length) {
      throw new Error(`matchesFieldCondition: unsupported operator(s): ${unknownKeys.join(', ')}`);
    }
    let result = true;
    if ('not' in condition) {
      if (condition.not === null) {
        result = result && (fieldValue !== null && fieldValue !== undefined);
      } else {
        result = result && (fieldValue !== condition.not);
      }
    }
    if ('lt' in condition) {
      const threshold = condition.lt instanceof Date ? condition.lt : new Date(condition.lt);
      result = result && (fieldValue !== null && fieldValue !== undefined && fieldValue < threshold);
    }
    if ('gt' in condition) {
      const threshold = condition.gt instanceof Date ? condition.gt : new Date(condition.gt);
      result = result && (fieldValue !== null && fieldValue !== undefined && fieldValue > threshold);
    }
    if ('gte' in condition) {
      const threshold = condition.gte instanceof Date ? condition.gte : new Date(condition.gte);
      result = result && (fieldValue !== null && fieldValue !== undefined && fieldValue >= threshold);
    }
    if ('lte' in condition) {
      const threshold = condition.lte instanceof Date ? condition.lte : new Date(condition.lte);
      result = result && (fieldValue !== null && fieldValue !== undefined && fieldValue <= threshold);
    }
    if ('in' in condition) {
      result = result && condition.in.includes(fieldValue);
    }
    return result;
  }

  // Date equality (claim token comparison)
  if (condition instanceof Date) {
    if (fieldValue === null || fieldValue === undefined) return false;
    const expected = condition.getTime();
    const actual = fieldValue instanceof Date ? fieldValue.getTime() : new Date(fieldValue).getTime();
    return actual === expected;
  }

  // Primitive equality
  return fieldValue === condition;
}

function matchesWhere(alert: any, where: any): boolean {
  if (where.accountId !== undefined && alert.accountId !== where.accountId) return false;
  if (where.status !== undefined && alert.status !== where.status) return false;
  if (where.pattern !== undefined && alert.pattern !== where.pattern) return false;
  if (where.digestClaimedAt !== undefined && !matchesFieldCondition(alert.digestClaimedAt, where.digestClaimedAt)) return false;
  if (where.digestSentAt !== undefined && !matchesFieldCondition(alert.digestSentAt, where.digestSentAt)) return false;
  if (where.id?.in !== undefined) {
    if (!where.id.in.includes(alert.id)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Prisma mock (stateful, CAS-correct)
// ---------------------------------------------------------------------------

function makePrismaMock() {
  return {
    whatsAppAccount: {
      findMany: jest.fn(async ({ where, select }: any) => {
        return accountStore.filter((a: any) => {
          if (where?.isActive !== undefined && a.isActive !== where.isActive) return false;
          return true;
        });
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        return accountStore.find((a: any) => a.id === where.id) ?? null;
      }),
    },
    behavioralAlert: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `alert-${Math.random().toString(36).slice(2)}`, ...data };
        alertStore.push(row);
        return row;
      }),
      findMany: jest.fn(async ({ where, select }: any) => {
        const results = alertStore.filter((a) => matchesWhere(a, where ?? {}));
        if (!select) return results;
        // Apply select projection
        return results.map((r) => {
          const out: any = {};
          for (const key of Object.keys(select)) {
            if (select[key]) out[key] = r[key];
          }
          return out;
        });
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        return alertStore.find((a) => matchesWhere(a, where ?? {})) ?? null;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const matches = alertStore.filter((a) => matchesWhere(a, where ?? {}));
        for (const m of matches) Object.assign(m, data);
        return { count: matches.length };
      }),
      aggregate: jest.fn(async ({ where, _max }: any) => {
        const matches = alertStore.filter((a) => matchesWhere(a, where ?? {}));
        const out: any = { _max: {} };
        if (_max?.digestSentAt) {
          const dates = matches.map((m) => m.digestSentAt).filter((d) => d !== null);
          out._max.digestSentAt = dates.length
            ? new Date(Math.max(...dates.map((d: Date) => d.getTime())))
            : null;
        }
        return out;
      }),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        // Match by compound key accountId_chatId_pattern
        const existing = alertStore.find(
          (a) =>
            a.accountId === where.accountId_chatId_pattern.accountId &&
            a.chatId === where.accountId_chatId_pattern.chatId &&
            a.pattern === where.accountId_chatId_pattern.pattern,
        );
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { id: `alert-${Math.random().toString(36).slice(2)}`, ...create };
        alertStore.push(row);
        return row;
      }),
    },
    // BaseProcessorService uses these; provide stubs so the module compiles.
    message: {
      findMany: jest.fn(async () => []),
      groupBy: jest.fn(async () => []),
    },
    appConfig: {
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async ({ create }: any) => create),
    },
  };
}

// ---------------------------------------------------------------------------
// Default account used across all tests (acc-1)
// ---------------------------------------------------------------------------

const DEFAULT_ACCOUNT = {
  id: 'acc-1',
  name: 'Test Account',
  userId: 'user-1',
  isActive: true,
  AppConfig: {
    enableBehavioralAlerts: true,
    enableEmailAlerts: true,
    alertEmail: 'parent@example.com',
    gmailSenderEmail: 'sender@gmail.com',
    gmailAppPasswordEnc: 'enc:secret',
  },
};

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('BehavioralReportService', () => {
  let svc: BehavioralReportService;
  let processor: BehavioralAlertProcessorService;
  let prisma: ReturnType<typeof makePrismaMock>;
  let emailMock: { sendBehavioralDigest: jest.Mock };

  // appConfigService mock — returns a minimal AppConfig-compatible object
  const appConfigMock = {
    getConfig: jest.fn(async () => ({
      id: 'cfg-1',
      userId: 'user-1',
      accountId: 'acc-1',
      enableBehavioralAlerts: true,
      enableEmailAlerts: true,
      alertEmail: 'parent@example.com',
      enabledCategories: '[]',
      behavioralAlertSchedule: 'weekly',
      behavioralAlertMinMessages: 5,
      maxHistoryMessages: 100,
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  };

  beforeEach(async () => {
    // Reset shared state
    alertStore = [];
    accountStore = [DEFAULT_ACCOUNT];
    jest.clearAllMocks();

    prisma = makePrismaMock();
    emailMock = { sendBehavioralDigest: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BehavioralReportService,
        BehavioralAlertProcessorService,
        { provide: PrismaService, useValue: prisma },
        { provide: 'EmailService', useValue: emailMock },
        // Worker imports EmailService by class token; provide both forms
        {
          provide: require('./email.service').EmailService,
          useValue: emailMock,
        },
        {
          provide: require('./config.service').ConfigService,
          useValue: appConfigMock,
        },
        // BehavioralAlertProcessorService deps (stubs — not exercised by these tests)
        {
          provide: require('@nestjs/config').ConfigService,
          useValue: { get: jest.fn((k: string, d: any) => d) },
        },
        {
          provide: require('../database/sqlite-queue.service').SqliteQueueService,
          useValue: {
            initialize: jest.fn(),
            dequeue: jest.fn(async () => []),
            enqueue: jest.fn(),
            getQueueStats: jest.fn(async () => ({})),
          },
        },
        {
          provide: require('./llm.service').LLMService,
          useValue: { analyzeBehavioralPatterns: jest.fn() },
        },
      ],
    }).compile();

    svc = module.get<BehavioralReportService>(BehavioralReportService);
    processor = module.get<BehavioralAlertProcessorService>(BehavioralAlertProcessorService);
  });

  // -------------------------------------------------------------------------
  // T1: first-time send sets both timestamps
  // -------------------------------------------------------------------------

  test('T1: first-time send sets digestClaimedAt + digestSentAt, calls sendBehavioralDigest once', async () => {
    alertStore.push(makeAlert({}));

    await (svc as any).checkAndSendDigests();

    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);
    const row = alertStore[0];
    expect(row.digestClaimedAt).not.toBeNull();
    expect(row.digestSentAt).not.toBeNull();
    expect(row.digestSentAt.getTime()).toBeGreaterThanOrEqual(row.digestClaimedAt.getTime());
  });

  // -------------------------------------------------------------------------
  // T3: concurrent ticks send only one email (CAS)
  // -------------------------------------------------------------------------

  test('T3: two concurrent checkAndSendDigests() calls produce exactly one email', async () => {
    alertStore.push(makeAlert({ pattern: 'CONTROLLING' }));
    alertStore.push(makeAlert({ pattern: 'ESCALATION', chatId: 'chat-2' }));

    await Promise.all([
      (svc as any).checkAndSendDigests(),
      (svc as any).checkAndSendDigests(),
    ]);

    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);
    expect(alertStore.every((r) => r.digestSentAt !== null)).toBe(true);
  });

  // -------------------------------------------------------------------------
  // T10: send-once — re-running analysis on the same pattern does not re-notify
  // -------------------------------------------------------------------------

  test('T10: send-once policy — re-running analysis on the same pattern does not re-notify', async () => {
    alertStore.push(
      makeAlert({ accountId: 'acc-1', chatId: 'chat-1', pattern: 'CONTROLLING', severity: 5 }),
    );

    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);

    const after = alertStore.find(
      (a) => a.accountId === 'acc-1' && a.chatId === 'chat-1' && a.pattern === 'CONTROLLING',
    );
    expect(after?.digestSentAt).not.toBeNull();
    const sentAtSnapshot = after!.digestSentAt;

    // Simulate the analysis processor re-discovering the same pattern with updated evidence.
    await (processor as any).saveAlerts(
      'acc-1',
      'chat-1',
      mockMessages(),
      {
        patterns: [
          {
            pattern: 'CONTROLLING',
            severity: 5,
            summary: 'updated summary',
            evidence: ['baseline message'],
          },
        ],
        overallRisk: 'medium',
      },
      { triggeredBy: 'schedule:weekly', triggeringMessageId: null, triggeringConfidence: null },
    );

    await (svc as any).checkAndSendDigests();

    // No second email.
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);
    // digestSentAt unchanged (terminal state respected).
    const afterReanalysis = alertStore.find(
      (a) => a.accountId === 'acc-1' && a.chatId === 'chat-1' && a.pattern === 'CONTROLLING',
    );
    expect(afterReanalysis?.digestSentAt?.getTime()).toBe(sentAtSnapshot?.getTime());
    // UI-visible fields DID update via the upsert.
    expect(afterReanalysis?.summary).toBe('updated summary');
  });

  // -------------------------------------------------------------------------
  // T2: re-poll within 24h is blocked by cooldown
  // -------------------------------------------------------------------------

  test('T2: re-poll within 24h does not send a second digest', async () => {
    await prisma.behavioralAlert.create({ data: makeAlert({}) });
    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);

    // Add a new alert and re-poll — should still be blocked by cooldown.
    await prisma.behavioralAlert.create({ data: makeAlert({ pattern: 'ESCALATION' }) });
    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);
  });

  // -------------------------------------------------------------------------
  // T8: sweep with no stuck claims is a no-op
  // -------------------------------------------------------------------------

  test('T8: sweep with no stuck claims does not log', async () => {
    const logSpy = jest.spyOn((svc as any).logger, 'log');
    await (svc as any).recoverStuckClaims();
    const sweepLogs = logSpy.mock.calls.filter(call => String(call[0]).includes('behavioural_digest.swept'));
    expect(sweepLogs).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // T4: SMTP failure leaves claim in place, sweep retries after timeout
  // -------------------------------------------------------------------------

  test('T4: SMTP throws → claim held → no retry inside timeout → retried after sweep', async () => {
    await prisma.behavioralAlert.create({ data: makeAlert({}) });
    emailMock.sendBehavioralDigest.mockRejectedValueOnce(new Error('smtp down'));

    await (svc as any).checkAndSendDigests();

    const afterFail = await prisma.behavioralAlert.findFirst({ where: {} });
    expect(afterFail?.digestClaimedAt).not.toBeNull();
    expect(afterFail?.digestSentAt).toBeNull();

    // Re-poll within the claim timeout — no retry yet.
    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);

    // Backdate the claim to be older than CLAIM_TIMEOUT_MS.
    await prisma.behavioralAlert.updateMany({
      data: { digestClaimedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    });

    // Sweep + re-poll — now the alert is reclaimable and we succeed.
    emailMock.sendBehavioralDigest.mockResolvedValueOnce(undefined);
    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(2);
    const afterRecovery = await prisma.behavioralAlert.findFirst({ where: {} });
    expect(afterRecovery?.digestSentAt).not.toBeNull();
  });

  // -------------------------------------------------------------------------
  // T5: post-send update failure simulates worker death
  // -------------------------------------------------------------------------

  test('T5: post-send update failure simulates worker death — sweep recovers, second send is the documented residual duplicate', async () => {
    await prisma.behavioralAlert.create({ data: makeAlert({}) });

    // Simulate: sendBehavioralDigest succeeds, but the very next updateMany throws.
    // Per-tick call order: sweep(updateMany) → claim(updateMany) → sendDigest → markSent(updateMany)
    // We want: sweep=real, claim=real, markSent=throw, then all subsequent=real
    //
    // IMPORTANT: capture the underlying implementation BEFORE jest.spyOn replaces the property,
    // then delegate to it to avoid infinite recursion through the spy wrapper.
    const originalUpdateManyImpl = prisma.behavioralAlert.updateMany.getMockImplementation()!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const delegate = (arg: any) => (originalUpdateManyImpl as any)(arg);
    const updateSpy = jest.spyOn(prisma.behavioralAlert, 'updateMany')
      .mockImplementationOnce(delegate)  // sweep
      .mockImplementationOnce(delegate)  // claim
      .mockImplementationOnce(() => { throw new Error('db down'); })  // post-send mark
      .mockImplementation(delegate);                                   // all subsequent

    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);

    const stuck = await prisma.behavioralAlert.findFirst({ where: {} });
    expect(stuck?.digestClaimedAt).not.toBeNull();
    expect(stuck?.digestSentAt).toBeNull();

    // Within CLAIM_TIMEOUT_MS, no resend.
    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);

    // Past CLAIM_TIMEOUT_MS, sweep recycles and the alert is resent.
    await prisma.behavioralAlert.updateMany({
      data: { digestClaimedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    });
    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(2); // documented residual duplicate

    updateSpy.mockRestore();
  });

  // -------------------------------------------------------------------------
  // T7: alert during cooldown surfaces after cooldown expires
  // -------------------------------------------------------------------------

  test('T7: alert created during cooldown is included once cooldown elapses', async () => {
    await prisma.behavioralAlert.create({ data: makeAlert({}) });
    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);

    // Add new alert during cooldown.
    await prisma.behavioralAlert.create({ data: makeAlert({ pattern: 'ESCALATION' }) });

    // Backdate the first digest's send time to 25h ago by writing directly.
    await prisma.behavioralAlert.updateMany({
      where: { pattern: 'CONTROLLING' },
      data: { digestSentAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
    });

    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(2);
    const second = await prisma.behavioralAlert.findFirst({ where: { pattern: 'ESCALATION' } });
    expect(second?.digestSentAt).not.toBeNull();
  });

  // -------------------------------------------------------------------------
  // T6: acknowledged alerts are excluded from the digest
  // -------------------------------------------------------------------------

  test('T6: acknowledged alerts are excluded from the digest', async () => {
    await prisma.behavioralAlert.create({ data: makeAlert({ pattern: 'CONTROLLING' }) });
    await prisma.behavioralAlert.create({
      data: { ...makeAlert({ pattern: 'ESCALATION' }), status: 'acknowledged', acknowledgedAt: new Date() },
    });

    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).toHaveBeenCalledTimes(1);

    const acknowledged = await prisma.behavioralAlert.findFirst({ where: { pattern: 'ESCALATION' } });
    expect(acknowledged?.digestSentAt).toBeNull();
    expect(acknowledged?.digestClaimedAt).toBeNull();
  });

  // -------------------------------------------------------------------------
  // T9: pre-existing legacy rows (digestSentAt set by migration backfill) are not re-sent
  // -------------------------------------------------------------------------

  test('T9: pre-existing legacy rows (digestSentAt set by migration backfill) are not re-sent', async () => {
    const backfillTime = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000); // 10 days ago
    await prisma.behavioralAlert.create({
      data: { ...makeAlert({}), digestClaimedAt: backfillTime, digestSentAt: backfillTime },
    });

    await (svc as any).checkAndSendDigests();
    expect(emailMock.sendBehavioralDigest).not.toHaveBeenCalled();
  });
});
