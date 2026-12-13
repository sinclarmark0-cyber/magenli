import axios from 'axios';
import i18n from '../i18n/config';
import { router } from '../router';
import { useAuthStore } from '../store/authStore';

const apiClient = axios.create({
  // Empty string means same-origin (for Worker proxy), but add /api prefix
  baseURL: import.meta.env.VITE_API_URL === undefined ? 'http://localhost:3000/api' : (import.meta.env.VITE_API_URL || '/api'),
  withCredentials: true,
});

// Add account ID and language to requests
// Note: Auth token is now sent via httpOnly cookie (automatically by browser)
apiClient.interceptors.request.use((config) => {
  // Get selected account ID from localStorage
  const accountStorage = localStorage.getItem('account-storage');
  if (accountStorage) {
    try {
      const { state } = JSON.parse(accountStorage);
      if (state?.selectedAccountId) {
        config.headers['X-WhatsApp-Account-ID'] = state.selectedAccountId;
      }
    } catch (error) {
      console.warn('Failed to parse account ID:', error);
    }
  }

  // Add Accept-Language header from i18n
  config.headers['Accept-Language'] = i18n.language || 'en';

  return config;
});

// Add response interceptor to handle 401 errors
apiClient.interceptors.response.use(
  (response) => response, // Return successful responses as-is
  async (error) => {
    // Check if error is 401 Unauthorized
    if (error.response?.status === 401) {
      // Prevent redirect loops if already on login page
      const currentPath = window.location.pathname;
      if (currentPath === '/login') {
        console.log('[API] 401 on auth page, skipping redirect');
        return Promise.reject(error);
      }

      console.log('[API] 401 Unauthorized detected, clearing auth and redirecting to login');

      // Clear auth state
      const { clearAuth } = useAuthStore.getState();
      clearAuth();

      // Clear React Query cache
      const { queryClient } = await import('../App');
      queryClient.clear();

      // Redirect to login page
      router.navigate({ to: '/login', replace: true });

      // Return a rejected promise to stop further error handling
      return Promise.reject(error);
    }

    // 429 with a budget keyword: an AI call hit the OpenRouter budget cap.
    // Force-refresh local budget status so the warning banner shows up
    // immediately instead of waiting for the 60s poll.
    if ((error.response?.status === 429 || error.response?.status === 402) && looksLikeBudgetError(error)) {
      try {
        const { queryClient } = await import('../App');
        queryClient.invalidateQueries({ queryKey: ['budget', 'status'] });
      } catch {
        // App module not loaded yet (very early in startup); ignore.
      }
    }

    // For all other errors, pass through
    return Promise.reject(error);
  }
);

/** Detect an OpenRouter budget-exceeded body, regardless of where in the stack it surfaces. */
function looksLikeBudgetError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { response?: { data?: unknown }; message?: string };
  const data = e.response?.data;
  const haystack = [
    typeof data === 'string' ? data : '',
    typeof data === 'object' && data !== null
      ? JSON.stringify(data)
      : '',
    e.message ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return /budget|maxbudget|exceeded.*budget|exceededbudget/.test(haystack);
}

export const api = apiClient;

// Types
export interface Statistics {
  totalMessages: number;
  analyzedMessages: number;
  pendingAnalysis: number;
  totalDetections: number;
  messagesByType: Record<string, number>;
  detectionsByCategory: Record<string, number>;
  recentDetections: Array<{
    id: string;
    category: string;
    confidence: number;
    reasoning: string;
    createdAt: string;
    Message: {
      senderId?: string;
      senderName: string;
      senderProfilePicUrl?: string | null;
      chatName: string;
      chatProfilePicUrl?: string | null;
      timestamp: string;
      type: string;
    };
  }>;
}

export interface Message {
  id: string;
  whatsappMessageId: string;
  chatId: string;
  chatName?: string;
  chatType?: string | null;
  senderId: string;
  senderName: string;
  senderProfilePicUrl?: string | null;
  chatProfilePicUrl?: string | null;
  timestamp: string;
  type: string;
  content?: string;
  mediaUrl?: string;
  hasMedia: boolean;
  isAnalyzed: boolean;
  failureReason?: string | null;
  sentiment?: 'positive' | 'neutral' | 'negative' | null;
  fromMe: boolean;
  revokedOnWhatsAppAt?: string | null;
  detection?: Detection;
}

export interface Detection {
  id: string;
  messageId: string;
  Message?: {
    id: string;
    chatId: string;
    senderId: string;
    senderName: string;
    senderProfilePicUrl?: string | null;
    chatName?: string;
    chatProfilePicUrl?: string | null;
    timestamp: string;
    type: string;
    content?: string;
    revokedOnWhatsAppAt?: string | null;
  };
  category: string;
  confidence: number;
  reasoning: string;
  isForwarded: boolean;
  forwardedAt?: string;
  userFeedback?: string;
  createdAt: string;
}

export interface DetectionChat {
  chatId: string;
  chatName: string | null;
  detectionCount: number;
}

export interface DetectionChatsResponse {
  personalChats: DetectionChat[];
  groupChats: DetectionChat[];
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface Analytics {
  detectionsByCategory: Array<{
    category: string;
    count: number;
    averageConfidence: number;
  }>;
  detectionTrend: Array<{
    date: string;
    count: number;
    avgConfidence: number;
  }>;
  averageConfidence: number;
  feedbackStats: Record<string, number>;
  daysTracked: number;
}

export interface Topic {
  name: string;
  score: number;
}

export interface ChatInsights {
  sentimentScore: number;
  topics: Topic[];
  accountId: string;
  chatId: string;
  chatName?: string;
  positiveCount?: number;
  neutralCount?: number;
  negativeCount?: number;
  sentimentTrend?: string;
  topicCount?: number;
  relationshipType?: string;
  communicationPattern?: string;
  avgResponseTime?: number;
  messageBalance?: {
    userPercentage: number;
    contactPercentage: number;
  };
  relationshipNote?: string;
  language?: string;
  lastUpdated?: string;
  lastAnalyzed?: string;
}

export interface ScheduleStatus {
  status: string;
  nextRun?: string;
  lastRun?: string;
}

export interface TriggerGenerateResponse {
  success: boolean;
  jobId?: string;
}

// API Functions
export const statisticsApi = {
  getStatistics: () =>
    api.get<Statistics>('/messages/statistics').then(res => res.data),
};

export interface StalePendingAnalysis {
  count: number;
  staleMinutes: number;
  threshold: string;
}

export interface RetriggerAnalysisResponse {
  success: boolean;
  total: number;
  queued: number;
  failed: number;
  staleMinutes: number;
}

export interface ActiveChat {
  chatId: string;
  chatName: string | null;
  profilePicUrl: string | null;
  messageCount: number;
  lastMessageAt: string;
  sentiment?: {
    score: number;
    trend: 'improving' | 'stable' | 'declining' | null;
  };
}

export interface ActiveChatsResponse {
  personalChats: ActiveChat[];
  groupChats: ActiveChat[];
  period: string;
}

export const messagesApi = {
  getMessages: (
    page = 1,
    limit = 20,
    type?: string,
    search?: string,
    viewMode?: string,
    chatId?: string,
    hasDetection?: boolean,
    sentiment?: string,
  ) =>
    api
      .get<PaginatedResponse<Message>>('/messages', {
        params: { page, limit, type, search, viewMode, chatId, hasDetection, sentiment },
      })
      .then(res => res.data),

  getMessage: (id: string) =>
    api.get<Message>(`/messages/${id}`).then(res => res.data),

  deleteAllMessages: () =>
    api.delete<{ success: boolean; deletedCount: number; deletedMediaCount: number; deletedChannelsCount: number; deletedGroupsCount: number; message: string }>('/messages/all').then(res => res.data),

  getStalePendingAnalysis: (staleMinutes = 5) =>
    api.get<StalePendingAnalysis>('/messages/pending-analysis/stale', {
      params: { staleMinutes },
    }).then(res => res.data),

  retriggerStalePendingAnalysis: (staleMinutes = 5) =>
    api.post<RetriggerAnalysisResponse>('/messages/pending-analysis/retrigger', null, {
      params: { staleMinutes },
    }).then(res => res.data),

  getActiveChats: (period: 'day' | 'week' | 'month' = 'week') =>
    api.get<ActiveChatsResponse>('/messages/active-chats', {
      params: { period },
    }).then(res => res.data),

  getConversationSummary: (chatId: string) =>
    api
      .get<{ summary: string }>(`/messages/${encodeURIComponent(chatId)}/summary`)
      .then(res => res.data),
};

export const detectionsApi = {
  getDetections: (page = 1, limit = 20, category?: string | string[], chatId?: string) =>
    api
      .get<PaginatedResponse<Detection>>('/detections', {
        params: { page, limit, category: Array.isArray(category) ? category.join(',') : category, chatId },
      })
      .then(res => res.data),

  getDetectionChats: () =>
    api.get<DetectionChatsResponse>('/detections/chats').then(res => res.data),

  getDetection: (id: string) =>
    api.get<Detection>(`/detections/${id}`).then(res => res.data),

  updateFeedback: (id: string, feedback: 'CORRECT' | 'FALSE_POSITIVE') =>
    api
      .patch<Detection>(`/detections/${id}/feedback`, { feedback })
      .then(res => res.data),

  getAnalytics: () =>
    api.get<Analytics>('/detections/analytics').then(res => res.data),
};

export interface AppConfig {
  id: string;
  alertRecipient?: string;
  alertEmail?: string;
  gmailSenderEmail?: string | null;
  gmailAppPasswordSet?: boolean;
  forwardVideos: boolean;
  autoDeleteHarmful: boolean;
  confidenceThreshold: number;
  autoDeleteThreshold: number;
  enabledCategories: string[];
  maxForwardsPerHour: number;
  retentionDays: number;
  notifyOnWhatsappDisconnect: boolean;
  privacyMode: boolean;
  excludedContacts: string[]; // Array of contact names to exclude from monitoring
  excludedGroups: string[]; // Array of group names to exclude from monitoring
  skipChannels: boolean; // Skip messages from WhatsApp Channels/Newsletters
  enableChatInsights: boolean;
  chatInsightsSchedule: string; // 'hourly' | 'daily' | 'weekly'
  enableBehavioralAlerts: boolean;
  behavioralAlertSchedule: string; // 'daily' | 'weekly'
  behavioralAlertMinMessages: number;
  maxHistoryMessages: number;
  enableEmailAlerts: boolean; // Toggle email alerts independently
  enablePushAlerts: boolean; // Toggle push alerts independently
  language: string; // UI language: 'en' or 'he'
  createdAt: string;
  updatedAt: string;
}

export interface UpdateConfigDto {
  alertRecipient?: string;
  alertEmail?: string;
  gmailSenderEmail?: string | null;
  gmailAppPassword?: string | null;
  gmailAppPasswordSet?: boolean; // Read-only status returned by GET /config
  forwardVideos?: boolean;
  autoDeleteHarmful?: boolean;
  confidenceThreshold?: number;
  autoDeleteThreshold?: number;
  enabledCategories?: string[];
  maxForwardsPerHour?: number;
  retentionDays?: number;
  notifyOnWhatsappDisconnect?: boolean;
  privacyMode?: boolean;
  excludedContacts?: string[]; // Array of contact names to exclude from monitoring
  excludedGroups?: string[]; // Array of group names to exclude from monitoring
  skipChannels?: boolean; // Skip messages from WhatsApp Channels/Newsletters
  enableChatInsights?: boolean;
  chatInsightsSchedule?: string; // 'hourly' | 'daily' | 'weekly'
  enableBehavioralAlerts?: boolean;
  behavioralAlertSchedule?: string; // 'daily' | 'weekly'
  behavioralAlertMinMessages?: number;
  maxHistoryMessages?: number;
  enableEmailAlerts?: boolean; // Toggle email alerts independently
  enablePushAlerts?: boolean; // Toggle push alerts independently
  language?: string; // UI language: 'en' or 'he'
}

export const configApi = {
  getConfig: () =>
    api.get<AppConfig>('/config').then(res => res.data),

  updateConfig: (data: UpdateConfigDto) =>
    api.put<AppConfig>('/config', data).then(res => res.data),

  testEmail: () =>
    api.post<{ success: boolean }>('/config/test-email').then(res => res.data),
};

// WhatsApp Account
export interface WhatsAppAccount {
  id: string;
  userId: string;
  name: string;
  phoneNumber: string | null;
  isActive?: boolean; // Database field (static, may not reflect real-time status)
  isConnected?: boolean; // Real-time connection status from /whatsapp/accounts
  hasQrCode?: boolean; // QR code availability from /whatsapp/accounts
  profilePictureUrl?: string | null; // URL to account's WhatsApp profile picture
  createdAt: string;
  updatedAt: string;
}

export interface CreateAccountDto {
  name: string;
}

export interface UpdateAccountDto {
  name?: string;
}

export const accountsApi = {
  getAccounts: () =>
    api.get<WhatsAppAccount[]>('/accounts').then(res => res.data),

  createAccount: (data: CreateAccountDto) =>
    api.post<WhatsAppAccount>('/accounts', data).then(res => res.data),

  updateAccount: (id: string, data: UpdateAccountDto) =>
    api.put<WhatsAppAccount>(`/accounts/${id}`, data).then(res => res.data),

  deleteAccount: (id: string) =>
    api.delete(`/accounts/${id}`).then(res => res.data),
};

export interface LoginRequest {
  username: string;
  password: string;
}

export interface RegisterRequest {
  username: string;
  email?: string;
  password: string;
}

export interface AuthResponse {
  user: {
    id: string;
    username: string;
    email?: string;
    language?: string;
  };
}

export const authApi = {
  login: (data: LoginRequest) =>
    api.post<AuthResponse>('/auth/login', data).then(res => res.data),

  register: (data: RegisterRequest) =>
    api.post<AuthResponse>('/auth/register', data).then(res => res.data),

  logout: () =>
    api.post<{ message: string }>('/auth/logout').then(res => res.data),

  getMe: () =>
    api.get<{ userId?: string; id?: string; username: string; email: string; language?: string }>('/auth/me').then(res => res.data),
};

export const userApi = {
  deleteUser: async () => {
    const { data } = await api.delete<{ message: string }>('/user');
    return data;
  },
  updateLanguage: (language: string) =>
    api
      .patch<{ id: string; username: string; email: string | null; language: string }>(
        '/user/language',
        { language },
      )
      .then(res => res.data),
};

export interface WhatsAppDisconnectResponse {
  success: boolean;
  message: string;
}

export interface WhatsAppInitializeResponse {
  success: boolean;
  message: string;
}

export interface WhatsAppStatus {
  ready: boolean;
  hasQrCode: boolean;
  clientExists: boolean;
}

export interface ProfilePictureStatus {
  jid: string;
  hasPicture: boolean;
  version: number;
  updatedAt: string | null;
  isStale: boolean;
}

export interface RefreshProfilePicturesResponse {
  refreshed: number;
  failed: number;
}

export interface SubscribedChannel {
  id: string;
  accountId: string;
  channelJid: string;
  channelName: string;
  createdAt: string;
  updatedAt: string;
}

export const whatsappApi = {
  // Updated to use account-based endpoints
  getStatus: (accountId: string) =>
    api.get<WhatsAppStatus>(`/whatsapp/accounts/${accountId}/status`).then(res => res.data),

  initialize: (accountId: string) =>
    api.post<WhatsAppInitializeResponse>(`/whatsapp/accounts/${accountId}/initialize`).then(res => res.data),

  disconnect: (accountId: string) =>
    api.post<WhatsAppDisconnectResponse>(`/whatsapp/accounts/${accountId}/disconnect`).then(res => res.data),

  regenerateQR: (accountId: string) =>
    api.post<{ success: boolean; message: string }>(`/whatsapp/accounts/${accountId}/regenerate-qr`).then(res => res.data),

  getQR: (accountId: string) =>
    api.get(`/whatsapp/accounts/${accountId}/qr`, { responseType: 'blob' }).then(res => res.data),

  // List all accounts with connection status
  getAccountsWithStatus: () =>
    api.get<Array<WhatsAppAccount & { isConnected: boolean; hasQrCode: boolean }>>('/whatsapp/accounts').then(res => res.data),

  getChannels: (accountId: string) =>
    api.get<SubscribedChannel[]>(`/whatsapp/accounts/${accountId}/channels`).then(res => res.data),

  refreshChannels: (accountId: string) =>
    api.post<{ success: boolean; syncedCount: number; channels: SubscribedChannel[] }>(`/whatsapp/accounts/${accountId}/channels/refresh`).then(res => res.data),

  unfollowChannel: (accountId: string, jid: string) =>
    api.post<{ success: boolean; message: string }>(`/whatsapp/accounts/${accountId}/channels/${encodeURIComponent(jid)}/unfollow`).then(res => res.data),

  // Profile picture (persistent cache, version/ETag, background refresh)
  getProfilePicture: (
    jid: string,
    accountId: string,
    options?: { refresh?: 'background'; version?: number; force?: boolean },
  ) =>
    api.get<Blob>(`/whatsapp/profile-picture/${encodeURIComponent(jid)}`, {
      params: { accountId, ...options },
      responseType: 'blob',
    }).then(res => res.data),

  getProfilePictureStatus: (jid: string, accountId: string, staleHours?: number) =>
    api
      .get<ProfilePictureStatus>(`/whatsapp/profile-picture/${encodeURIComponent(jid)}/status`, {
        params: { accountId, ...(staleHours != null && { staleHours }) },
      })
      .then(res => res.data),

  refreshProfilePictures: (accountId: string, jids: string[]) =>
    api
      .post<RefreshProfilePicturesResponse>('/whatsapp/profile-picture/refresh', { accountId, jids })
      .then(res => res.data),
};

export const chatInsightsApi = {
  getChatInsights: (accountId: string) =>
    api.get<ChatInsights[]>('/chat-insights').then(res => res.data),

  triggerGenerate: (chatId?: string) =>
    api.post<TriggerGenerateResponse>('/chat-insights/generate', { chatId }).then(res => res.data),

  getScheduleStatus: () =>
    api.get<ScheduleStatus>('/chat-insights/schedule/status').then(res => res.data),
};

// Behavioral Alerts Types
export interface BehavioralAlert {
  id: string;
  accountId: string;
  chatId: string;
  contactJid: string;
  contactName: string | null;
  pattern: string;
  severity: number;
  summary: string;
  evidence: string; // JSON string array
  overallRisk: string;
  timeframeStart: string;
  timeframeEnd: string;
  status: string;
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

export const behavioralAlertsApi = {
  getAlerts: (params?: { status?: string; pattern?: string; minSeverity?: number }) =>
    api.get<BehavioralAlert[]>('/behavioral-alerts', { params }).then(res => res.data),

  getAlert: (id: string) =>
    api.get<BehavioralAlert>(`/behavioral-alerts/${id}`).then(res => res.data),

  updateStatus: (id: string, status: string) =>
    api.patch<BehavioralAlert>(`/behavioral-alerts/${id}/status`, { status }).then(res => res.data),

  getSummary: () =>
    api.get<BehavioralAlertSummary>('/behavioral-alerts/summary').then(res => res.data),

  triggerAnalysis: () =>
    api.post<{ message: string; jobId: string }>('/behavioral-alerts/generate').then(res => res.data),
};

// User Insights Types
export interface UserInsights {
  mood: {
    score: number;
    primary: 'positive' | 'neutral' | 'negative' | 'mixed';
    trend: 'improving' | 'stable' | 'declining';
  };
  topics: Array<{
    name: string;
    messageCount: number;
  }>;
  sentiment: {
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    totalMessages: number;
    distribution: {
      positive: number;
      neutral: number;
      negative: number;
    };
  };
  interactionPatterns: {
    mostActiveChats: Array<{
      chatId: string;
      chatName: string;
      messageCount: number;
      avgSentiment: number;
    }>;
    messageBalance: {
      userMessages: number;
      contactMessages: number;
      userPercentage: number;
      contactPercentage: number;
    };
    relationshipTypes: Array<{
      type: 'supportive' | 'hostile' | 'neutral' | 'mixed' | 'professional' | 'personal';
      count: number;
    }>;
  };
  period: {
    start: string;
    end: string;
    days: number;
  };
  lastUpdated: string;
}

// User Insights API
export const userInsightsApi = {
  getUserInsights: () =>
    api.get<UserInsights>('/messages/user-insights').then(res => res.data),
};

// Notifications API
export interface NotificationStatus {
  pushEnabled: boolean;
  pushSubscriptions: number;
  websocketConnections: number;
  isOnline: boolean;
}

export interface VapidKeyResponse {
  publicKey: string | null;
  enabled: boolean;
}

export const notificationsApi = {
  getVapidKey: () =>
    api.get<VapidKeyResponse>('/notifications/vapid-key').then(res => res.data),

  getStatus: () =>
    api.get<NotificationStatus>('/notifications/status').then(res => res.data),

  subscribe: (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    api.post<{ success: boolean; subscriptionId: string }>('/notifications/push/subscribe', subscription).then(res => res.data),

  unsubscribe: (endpoint: string) =>
    api.delete<{ success: boolean }>('/notifications/push/unsubscribe', { data: { endpoint } }).then(res => res.data),

  getSubscriptions: () =>
    api.get<{ count: number; subscriptions: Array<{ id: string; endpoint: string; createdAt: string }> }>('/notifications/push/subscriptions').then(res => res.data),
};

export interface BudgetStatus {
  overBudget: boolean;
  reason: string | null;
  changedAt: string | null;
}

export const budgetApi = {
  getStatus: () =>
    api.get<BudgetStatus>('/budget/status').then(res => res.data),
};

// Timeline Types
export interface TimelineDataPoint {
  date: string;
  messageCount: number;
  detectionCount: number;
  avgConfidence: number | null;
  riskScore: number;
  sentiment: number | null;
  topics: string[];
  patterns: string[];
}

export interface TimelineData {
  chatId: string;
  contactJid: string;
  contactName: string | null;
  dataPoints: TimelineDataPoint[];
  currentRiskScore: number;
  riskTrend: 'increasing' | 'decreasing' | 'stable';
  riskChange: number;
  totalMessages: number;
  totalDetections: number;
  firstMessageDate: string | null;
  lastMessageDate: string | null;
}

export interface RiskProgressionPoint {
  date: string;
  riskScore: number;
  sentiment: number | null;
  hasAlert: boolean;
  hasDetection: boolean;
}

export interface TimelineAnomaly {
  id: string;
  accountId: string;
  chatId: string;
  contactJid: string;
  contactName: string | null;
  detectedAt: string;
  anomalyType: string;
  severity: number;
  description: string;
  evidenceIds: string[];
  status: 'active' | 'acknowledged'; // 'dismissed' is deprecated but may exist in older records
  acknowledgedAt: string | null;
}

export interface ComparisonData {
  chatId: string;
  contactName: string | null;
  avgRiskScore: number;
  detectionRate: number;
  sentimentTrend: 'positive' | 'negative' | 'neutral';
  totalMessages: number;
  totalDetections: number;
}

export interface TopRiskContact {
  chatId: string;
  contactName: string | null;
  currentRiskScore: number;
  riskChange: number;
  trend: 'increasing' | 'decreasing' | 'stable';
}

export type TimelineRange = '7d' | '30d' | '90d' | 'all';

export const timelineApi = {
  getTimelineData: (chatId: string, range: TimelineRange = '30d') =>
    api.get<TimelineData>(`/timeline/${encodeURIComponent(chatId)}`, { params: { range } }).then(res => res.data),

  getRiskProgression: (chatId: string, range: TimelineRange = '30d') =>
    api.get<RiskProgressionPoint[]>(`/timeline/${encodeURIComponent(chatId)}/risk-progression`, { params: { range } }).then(res => res.data),

  getChatAnomalies: (chatId: string) =>
    api.get<TimelineAnomaly[]>(`/timeline/${encodeURIComponent(chatId)}/anomalies`).then(res => res.data),

  getAllAnomalies: () =>
    api.get<TimelineAnomaly[]>('/timeline/anomalies/all').then(res => res.data),

  compareContacts: (chatIds: string[]) =>
    api.post<ComparisonData[]>('/timeline/compare', { chatIds }).then(res => res.data),

  getTopRiskContacts: (limit: number = 5) =>
    api.get<TopRiskContact[]>('/timeline/top-risk/contacts', { params: { limit } }).then(res => res.data),

  updateAnomalyStatus: (id: string, status: 'active' | 'acknowledged' | 'dismissed') =>
    api.patch<TimelineAnomaly>(`/timeline/anomalies/${id}/status`, { status }).then(res => res.data),

  refreshSnapshots: () =>
    api.post<{ message: string; generated: number; updated: number }>('/timeline/snapshots/refresh').then(res => res.data),
};
