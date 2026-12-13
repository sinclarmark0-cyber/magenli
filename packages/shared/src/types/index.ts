// ============================================================================
// Behavioral Pattern Analysis Types
// ============================================================================

export const BehavioralPattern = {
  GROOMING: 'GROOMING',
  MANIPULATION: 'MANIPULATION',
  ESCALATION: 'ESCALATION',
  ISOLATION: 'ISOLATION',
  CONTROLLING: 'CONTROLLING',
  EMOTIONAL_ABUSE: 'EMOTIONAL_ABUSE',
  PEER_PRESSURE: 'PEER_PRESSURE',
  INAPPROPRIATE_CONTACT: 'INAPPROPRIATE_CONTACT',
} as const;

export type BehavioralPattern = typeof BehavioralPattern[keyof typeof BehavioralPattern];

export const BehavioralAlertStatus = {
  ACTIVE: 'active',
  ACKNOWLEDGED: 'acknowledged',
  // Note: 'dismissed' status is deprecated but may exist in older database records
} as const;

export type BehavioralAlertStatus = typeof BehavioralAlertStatus[keyof typeof BehavioralAlertStatus];

export const BehavioralRiskLevel = {
  NONE: 'none',
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
} as const;

export type BehavioralRiskLevel = typeof BehavioralRiskLevel[keyof typeof BehavioralRiskLevel];

export interface EvidenceItem {
  text: string;
  sender: string | null;
  timestamp: string | null;
  isFromContact: boolean | null;
  matchedQuote: string;
}

export function isEnrichedEvidence(evidence: unknown[]): evidence is EvidenceItem[] {
  return evidence.length > 0 && typeof evidence[0] === 'object' && evidence[0] !== null && 'text' in (evidence[0] as Record<string, unknown>);
}

export interface BehavioralAlertData {
  id: string;
  accountId: string;
  chatId: string;
  contactJid: string;
  contactName: string | null;
  pattern: BehavioralPattern;
  severity: number;
  summary: string;
  evidence: EvidenceItem[] | string[];
  overallRisk: BehavioralRiskLevel;
  timeframeStart: string;
  timeframeEnd: string;
  status: BehavioralAlertStatus;
  acknowledgedAt: string | null;
  digestClaimedAt: string | null;
  digestSentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BehavioralAlertSummary {
  totalActive: number;
  bySeverity: { high: number; medium: number; low: number };
  byPattern: Record<string, number>;
  highestSeverityContact: { contactName: string; severity: number; pattern: string } | null;
}

export interface BehavioralAnalysisResult {
  patterns: Array<{
    pattern: BehavioralPattern;
    severity: number;
    summary: string;
    evidence: string[];
  }>;
  overallRisk: BehavioralRiskLevel;
  safeConversation: boolean;
  contactBehaviorSummary: string;
}

export function isValidBehavioralPattern(value: string): value is BehavioralPattern {
  return Object.values(BehavioralPattern).includes(value as BehavioralPattern);
}

export function isValidBehavioralAlertStatus(value: string): value is BehavioralAlertStatus {
  return Object.values(BehavioralAlertStatus).includes(value as BehavioralAlertStatus);
}

export function isValidBehavioralRiskLevel(value: string): value is BehavioralRiskLevel {
  return Object.values(BehavioralRiskLevel).includes(value as BehavioralRiskLevel);
}

