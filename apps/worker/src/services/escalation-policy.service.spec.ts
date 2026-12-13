import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { EscalationPolicyService } from './escalation-policy.service';

describe('EscalationPolicyService', () => {
  const build = async (env: Record<string, string>): Promise<EscalationPolicyService> => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EscalationPolicyService,
        {
          provide: ConfigService,
          useValue: { get: jest.fn((key: string) => env[key]) },
        },
      ],
    }).compile();
    return module.get(EscalationPolicyService);
  };

  it('is disabled when ANALYSIS_ESCALATION_MODEL is unset or blank', async () => {
    const unset = await build({});
    expect(unset.isEnabled()).toBe(false);
    expect(unset.getModel()).toBeNull();
    expect(unset.shouldEscalate('PROFANITY', 75)).toBe(false);

    const blank = await build({ ANALYSIS_ESCALATION_MODEL: '   ' });
    expect(blank.isEnabled()).toBe(false);
  });

  it('escalates flagged verdicts inside the default 50-90 band (inclusive)', async () => {
    const policy = await build({ ANALYSIS_ESCALATION_MODEL: 'magenli-escalation' });

    expect(policy.shouldEscalate('PROFANITY', 50)).toBe(true);
    expect(policy.shouldEscalate('PROFANITY', 70)).toBe(true);
    expect(policy.shouldEscalate('PROFANITY', 90)).toBe(true);
  });

  it('trusts the screen outside the band', async () => {
    const policy = await build({ ANALYSIS_ESCALATION_MODEL: 'magenli-escalation' });

    expect(policy.shouldEscalate('PROFANITY', 49)).toBe(false);
    expect(policy.shouldEscalate('PROFANITY', 91)).toBe(false);
    expect(policy.shouldEscalate('PROFANITY', 100)).toBe(false);
  });

  it('never escalates benign verdicts', async () => {
    const policy = await build({ ANALYSIS_ESCALATION_MODEL: 'magenli-escalation' });

    expect(policy.shouldEscalate(null, 75)).toBe(false);
  });

  it('honors a custom band and falls back on unparsable values', async () => {
    const custom = await build({
      ANALYSIS_ESCALATION_MODEL: 'magenli-escalation',
      ANALYSIS_ESCALATION_MIN_CONF: '60',
      ANALYSIS_ESCALATION_MAX_CONF: '95',
    });
    expect(custom.shouldEscalate('PROFANITY', 55)).toBe(false);
    expect(custom.shouldEscalate('PROFANITY', 95)).toBe(true);

    const garbage = await build({
      ANALYSIS_ESCALATION_MODEL: 'magenli-escalation',
      ANALYSIS_ESCALATION_MIN_CONF: 'not-a-number',
    });
    expect(garbage.shouldEscalate('PROFANITY', 50)).toBe(true); // default min 50
  });
});
