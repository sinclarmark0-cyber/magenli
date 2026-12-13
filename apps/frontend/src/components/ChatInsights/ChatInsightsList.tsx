import { useState } from 'react';
import { Box, Typography, Accordion, AccordionSummary, AccordionDetails, Chip, IconButton, CircularProgress, Tooltip, Alert, Snackbar } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import RefreshIcon from '@mui/icons-material/Refresh';
import TimelineIcon from '@mui/icons-material/Timeline';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ChatInsights, chatInsightsApi } from '../../services/api';
import { AnimatedCard } from '../ui/AnimatedCard';
import { SentimentScore, SentimentTrendIndicator, SentimentCounts } from './Sentiment';
import { RiskProgressionChart } from '../Timeline/RiskProgressionChart';
import { formatDisplayName } from '../../utils/formatters';
import { ContactAvatar } from '../ContactAvatar';

const RELATIONSHIP_TYPES = new Set([
  'supportive',
  'hostile',
  'neutral',
  'mixed',
  'professional',
  'personal',
]);
const COMMUNICATION_PATTERNS = new Set(['balanced', 'dominant', 'passive', 'intermittent']);

function translateRelationshipType(raw: string, t: TFunction<'chatInsights'>): string {
  const key = raw.trim().toLowerCase();
  if (!RELATIONSHIP_TYPES.has(key)) return raw;
  return t(`relationshipTypes.${key}`);
}

function translateCommunicationPattern(raw: string, t: TFunction<'chatInsights'>): string {
  const key = raw.trim().toLowerCase();
  if (!COMMUNICATION_PATTERNS.has(key)) return raw;
  return t(`communicationPatterns.${key}`);
}

/** Optional Hebrew labels for common English topic titles from older analyses */
function translateTopicLabel(name: string, lang: string, t: TFunction<'chatInsights'>): string {
  if (!lang.startsWith('he')) return name;
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  if (!slug) return name;
  return t(`topicHints.${slug}`, { defaultValue: name });
}

/**
 * Format a date as relative time in the active UI language.
 */
function formatRelativeTime(
  dateStr: string,
  t: TFunction<'chatInsights'>,
  lang: string,
): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffMin < 1) return t('relativeUpdated.lessThanMinute');

  const he = lang.startsWith('he');
  if (diffMin < 60) {
    return he
      ? t('relativeUpdated.minutesHe', { count: diffMin })
      : t('relativeUpdated.minutes', { count: diffMin });
  }
  if (diffHour < 24) {
    return he
      ? t('relativeUpdated.hoursHe', { count: diffHour })
      : t('relativeUpdated.hours', { count: diffHour });
  }
  return he
    ? t('relativeUpdated.daysHe', { count: diffDay })
    : t('relativeUpdated.days', { count: diffDay });
}

interface InsightCardProps {
  insight: ChatInsights;
  isRefreshing: boolean;
  onRefresh: () => void;
  onViewTimeline: (chatId: string) => void;
}

function InsightCard({ insight, isRefreshing, onRefresh, onViewTimeline }: InsightCardProps) {
  const { t, i18n } = useTranslation('chatInsights');
  const { t: tTimeline } = useTranslation('timeline');
  const lang = i18n.language || 'en';

  const totalSentiments = (insight.positiveCount || 0) + (insight.neutralCount || 0) + (insight.negativeCount || 0);
  const chatMessagesHref = insight.negativeCount
    ? `/messages?chatId=${encodeURIComponent(insight.chatId)}&sentiment=negative`
    : undefined;

  return (
    <AnimatedCard
      sx={{
        p: { xs: 2, sm: 3 },
        minHeight: 200,
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      <Box sx={{ minWidth: 0, maxWidth: '100%' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2, flexDirection: { xs: 'column', sm: 'row' }, gap: 2 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
              <ContactAvatar
                name={insight.chatName || insight.chatId}
                profilePicUrl={null}
                size="medium"
              />
              <Typography
                variant="h6"
                noWrap
                sx={{
                  fontWeight: 600,
                  flex: 1
                }}>
                {formatDisplayName(insight.chatName, insight.chatId)}
              </Typography>
              <Tooltip title={isRefreshing ? t('refresh.loading') : t('refresh.button')}>
                <span>
                  <IconButton
                    size="small"
                    onClick={onRefresh}
                    disabled={isRefreshing}
                    sx={{ ml: 1 }}
                  >
                    {isRefreshing ? (
                      <CircularProgress size={18} />
                    ) : (
                      <RefreshIcon fontSize="small" />
                    )}
                  </IconButton>
                </span>
              </Tooltip>
            </Box>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              {insight.lastUpdated ? formatRelativeTime(insight.lastUpdated, t, lang) : t('never')}
            </Typography>
            {insight.sentimentTrend && (
              <Box sx={{ mt: 1 }}>
                <SentimentTrendIndicator
                  trend={insight.sentimentTrend}
                  size="small"
                  href={
                    insight.sentimentTrend.toLowerCase() === 'declining'
                      ? chatMessagesHref
                      : undefined
                  }
                />
              </Box>
            )}
          </Box>
          <SentimentScore score={insight.sentimentScore} size="medium" showLabel />
        </Box>

        {totalSentiments > 0 && (
          <Box sx={{ mt: 2 }}>
            <Typography
              variant="caption"
              gutterBottom
              sx={{
                color: "text.secondary",
                display: "block",
                mb: 1
              }}>
              {t('sentimentDistribution')}
            </Typography>
            <SentimentCounts
              positiveCount={insight.positiveCount || 0}
              neutralCount={insight.neutralCount || 0}
              negativeCount={insight.negativeCount || 0}
              variant="detailed"
              negativeHref={chatMessagesHref}
            />
          </Box>
        )}

        {insight.topicCount && (
          <Box sx={{ mt: 2 }}>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              {t('topics')}: {insight.topicCount}
            </Typography>
          </Box>
        )}

        {insight.topics && insight.topics.length > 0 && (
          <Box sx={{ mt: 2 }}>
            <Accordion>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Typography variant="subtitle2" sx={{
                  fontWeight: 600
                }}>
                  {t('topics')} ({insight.topics.length})
                </Typography>
              </AccordionSummary>
              <AccordionDetails>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                  {insight.topics.map((topic, index) => (
                    <Chip
                      key={index}
                      label={translateTopicLabel(topic.name, lang, t)}
                      size="small"
                      variant="outlined"
                      sx={{
                        borderRadius: 2,
                      }}
                    />
                  ))}
                </Box>
              </AccordionDetails>
            </Accordion>
          </Box>
        )}

        {insight.relationshipType && (
          <Box sx={{ mt: 2 }}>
            <Accordion>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Typography variant="subtitle2" sx={{
                  fontWeight: 600
                }}>
                  {t('relationshipSummary')}
                </Typography>
              </AccordionSummary>
              <AccordionDetails>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                  <Box>
                    <Typography
                      variant="caption"
                      gutterBottom
                      sx={{
                        color: "text.secondary",
                        display: "block"
                      }}>
                      {t('relationshipType')}
                    </Typography>
                    <Chip
                      label={translateRelationshipType(insight.relationshipType, t)}
                      size="small"
                      color="primary"
                      variant="outlined"
                      sx={{
                        '& .MuiChip-label': {
                          color: 'common.white',
                          fontWeight: 500,
                        },
                      }}
                    />
                  </Box>

                  {insight.communicationPattern && (
                    <Box>
                      <Typography
                        variant="caption"
                        gutterBottom
                        sx={{
                          color: "text.secondary",
                          display: "block"
                        }}>
                        {t('communicationPattern')}
                      </Typography>
                      <Chip
                        label={translateCommunicationPattern(insight.communicationPattern, t)}
                        size="small"
                        color="secondary"
                        variant="outlined"
                        sx={{
                          '& .MuiChip-label': {
                            color: 'common.white',
                            fontWeight: 500,
                          },
                        }}
                      />
                    </Box>
                  )}

                  {insight.avgResponseTime && (
                    <Box>
                      <Typography
                        variant="caption"
                        gutterBottom
                        sx={{
                          color: "text.secondary",
                          display: "block"
                        }}>
                        {t('avgResponseTime')}
                      </Typography>
                      <Typography variant="body2">
                        {insight.avgResponseTime} {t('minutes')}
                      </Typography>
                    </Box>
                  )}

                  {insight.messageBalance && (
                    <Box>
                      <Typography
                        variant="caption"
                        gutterBottom
                        sx={{
                          color: "text.secondary",
                          display: "block"
                        }}>
                        {t('messageBalance')}
                      </Typography>
                      <Typography variant="body2">
                        {t('user')}: {insight.messageBalance.userPercentage.toFixed(1)}% | {t('contact')}: {insight.messageBalance.contactPercentage.toFixed(1)}%
                      </Typography>
                    </Box>
                  )}

                  {insight.relationshipNote && (
                    <Box>
                      <Typography
                        variant="caption"
                        gutterBottom
                        sx={{
                          color: "text.secondary",
                          display: "block"
                        }}>
                        {t('note')}
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={[{
                          color: "text.secondary"
                        }, lang.startsWith('he')
                          ? { direction: 'rtl', textAlign: 'start', unicodeBidi: 'plaintext' }
                          : undefined]}>
                        {insight.relationshipNote}
                      </Typography>
                    </Box>
                  )}
                </Box>
              </AccordionDetails>
            </Accordion>
          </Box>
        )}

        {/* Risk Timeline Section */}
        <Box sx={{ mt: 2 }}>
          <Accordion>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <TimelineIcon fontSize="small" color="action" />
                <Typography variant="subtitle2" sx={{
                  fontWeight: 600
                }}>
                  {tTimeline('riskChart.title')}
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails sx={{ p: 0, overflow: 'hidden', maxWidth: '100%' }}>
              <RiskProgressionChart
                chatId={insight.chatId}
                compact
                initialRange="30d"
                onExpand={() => onViewTimeline(insight.chatId)}
              />
            </AccordionDetails>
          </Accordion>
        </Box>
      </Box>
    </AnimatedCard>
  );
}

interface ChatInsightsListProps {
  insights: ChatInsights[];
}

export function ChatInsightsList({ insights }: ChatInsightsListProps) {
  const { t } = useTranslation('chatInsights');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [refreshingChats, setRefreshingChats] = useState<Set<string>>(new Set());
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });

  const refreshMutation = useMutation({
    mutationFn: (chatId: string) => chatInsightsApi.triggerGenerate(chatId),
    onMutate: (chatId) => {
      setRefreshingChats((prev) => new Set(prev).add(chatId));
    },
    onSuccess: () => {
      setSnackbar({ open: true, message: t('refresh.success'), severity: 'success' });
      // Invalidate to refetch the insights after a short delay
      // (the background job needs time to complete)
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['chatInsights'] });
      }, 2000);
    },
    onError: () => {
      setSnackbar({ open: true, message: t('refresh.error'), severity: 'error' });
    },
    onSettled: (_, __, chatId) => {
      setRefreshingChats((prev) => {
        const next = new Set(prev);
        next.delete(chatId);
        return next;
      });
    },
  });

  const handleRefresh = (chatId: string) => {
    refreshMutation.mutate(chatId);
  };

  const handleViewTimeline = (chatId: string) => {
    navigate({ to: `/timeline/${chatId}` });
  };

  const handleCloseSnackbar = () => {
    setSnackbar((prev) => ({ ...prev, open: false }));
  };

  return (
    <>
      <Box
        sx={{
          display: 'grid',
          minWidth: 0,
          width: '100%',
          gridTemplateColumns: {
            xs: '1fr',
            sm: 'repeat(2, 1fr)',
            md: 'repeat(auto-fill, minmax(300px, 1fr))',
          },
          gap: { xs: 2, sm: 3 },
        }}
      >
        <AnimatePresence mode="popLayout">
          {insights.map((insight, index) => (
            <motion.div
              key={insight.chatId}
              style={{ minWidth: 0, width: '100%' }}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              transition={{ duration: 0.3, delay: index * 0.05 }}
            >
              <InsightCard
                insight={insight}
                isRefreshing={refreshingChats.has(insight.chatId)}
                onRefresh={() => handleRefresh(insight.chatId)}
                onViewTimeline={handleViewTimeline}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </Box>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={handleCloseSnackbar}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={handleCloseSnackbar} severity={snackbar.severity} variant="filled">
          {snackbar.message}
        </Alert>
      </Snackbar>
    </>
  );
}
