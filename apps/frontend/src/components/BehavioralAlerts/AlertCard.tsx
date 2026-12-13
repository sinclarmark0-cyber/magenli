import { useMemo } from 'react';
import { Box, Typography, Chip, IconButton, Tooltip, Accordion, AccordionSummary, AccordionDetails } from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  CheckCircleOutlineOutlined as MarkAsReadIcon,
  Timeline as TimelineIcon,
  FormatQuote as QuoteIcon,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { BehavioralAlert, behavioralAlertsApi } from '../../services/api';
import { AnimatedCard } from '../ui/AnimatedCard';
import { ContactAvatar } from '../ContactAvatar';
import { PatternBadge } from './PatternBadge';
import { SeverityIndicator } from './SeverityIndicator';
import { TimelineVisualization } from '../Timeline/TimelineVisualization';
import { formatDisplayName } from '../../utils/formatters';
import { designTokens } from '../../theme';

interface AlertCardProps {
  alert: BehavioralAlert;
  accountId: string;
}

export function AlertCard({ alert, accountId }: AlertCardProps) {
  const { t } = useTranslation('behavioralAlerts');
  const { t: tTimeline } = useTranslation('timeline');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const updateStatusMutation = useMutation({
    mutationFn: (status: string) => behavioralAlertsApi.updateStatus(alert.id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['behavioralAlerts', accountId] });
      queryClient.invalidateQueries({ queryKey: ['behavioralAlertsSummary', accountId] });
    },
  });

  // Format date range
  const formatTimeframe = () => {
    const start = new Date(alert.timeframeStart);
    const end = new Date(alert.timeframeEnd);
    return `${start.toLocaleDateString()} - ${end.toLocaleDateString()}`;
  };

  // Get risk level color
  const getRiskColor = () => {
    switch (alert.overallRisk) {
      case 'critical': return designTokens.colors.error.dark;
      case 'high': return designTokens.colors.error.main;
      case 'medium': return designTokens.colors.warning.main;
      case 'low': return designTokens.colors.warning.light;
      default: return designTokens.colors.info.main;
    }
  };

  const isActive = alert.status === 'active';

  // Normalize evidence to enriched format (handles both new EvidenceItem[] and legacy string[])
  const evidenceItems = useMemo(() => {
    if (!alert.evidence) return [];
    try {
      const parsed = typeof alert.evidence === 'string' ? JSON.parse(alert.evidence) : alert.evidence;
      if (!Array.isArray(parsed)) return [];
      return parsed.map((item: any) => {
        if (typeof item === 'string') {
          return { text: item, sender: null, timestamp: null, isFromContact: null, matchedQuote: item };
        }
        return item;
      });
    } catch {
      return [];
    }
  }, [alert.evidence]);

  return (
    <AnimatedCard
      sx={{
        position: 'relative',
        overflow: 'visible',
      }}
    >
      <Box sx={{ p: 3 }}>
        {/* Header */}
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2, mb: 2 }}>
          <ContactAvatar
            name={alert.contactName || alert.contactJid}
            profilePicUrl={null}
            size="large"
          />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" noWrap sx={{
              fontWeight: 600
            }}>
              {formatDisplayName(alert.contactName, alert.contactJid)}
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
              <PatternBadge pattern={alert.pattern} size="small" />
              <Chip
                label={t(`riskLevels.${alert.overallRisk}`)}
                size="small"
                sx={{
                  backgroundColor: `${getRiskColor()}20`,
                  color: getRiskColor(),
                  fontWeight: 600,
                }}
              />
            </Box>
          </Box>
          <Chip
            label={t(`statuses.${alert.status}`)}
            size="small"
            color={isActive ? 'error' : 'default'}
            variant={isActive ? 'filled' : 'outlined'}
          />
        </Box>

        {/* Severity Indicator */}
        <Box sx={{ mb: 2 }}>
          <SeverityIndicator severity={alert.severity} size="medium" />
        </Box>

        {/* Summary */}
        <Typography
          variant="body2"
          sx={{
            color: "text.secondary",
            mb: 2
          }}>
          {alert.summary}
        </Typography>

        {/* Timeframe */}
        <Typography
          variant="caption"
          sx={{
            color: "text.secondary",
            display: "block",
            mb: 2
          }}>
          {t('alertCard.timeframe')}: {formatTimeframe()}
        </Typography>

        {/* Evidence */}
        {evidenceItems.length > 0 && (
          <Accordion sx={{ '&:before': { display: 'none' } }} elevation={0}>
            <AccordionSummary
              expandIcon={<ExpandMoreIcon />}
              sx={{ px: 0 }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <QuoteIcon fontSize="small" color="action" />
                <Typography variant="subtitle2" sx={{
                  fontWeight: 600
                }}>
                  {t('alertCard.evidence')} ({evidenceItems.length})
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails sx={{ px: 0, pt: 0 }}>
              {evidenceItems.map((item, idx) => (
                <Box
                  key={idx}
                  sx={{
                    mb: idx < evidenceItems.length - 1 ? 1 : 0,
                    p: 1.5,
                    borderRadius: 1,
                    backgroundColor: item.isFromContact
                      ? `${getRiskColor()}12`
                      : 'action.hover',
                    border: `1px solid ${item.isFromContact ? `${getRiskColor()}30` : 'divider'}`,
                  }}
                >
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                    <Typography variant="caption" sx={{
                      fontWeight: 600
                    }}>
                      {item.sender || t('alertCard.unknownSender')}
                    </Typography>
                    {item.timestamp && (
                      <Typography variant="caption" sx={{
                        color: "text.secondary"
                      }}>
                        {new Date(item.timestamp).toLocaleString()}
                      </Typography>
                    )}
                  </Box>
                  <Typography variant="body2" sx={{ fontStyle: 'italic' }}>
                    "{item.text}"
                  </Typography>
                </Box>
              ))}
            </AccordionDetails>
          </Accordion>
        )}

        {/* Timeline Context */}
        <Accordion sx={{ mt: 2, '&:before': { display: 'none' } }} elevation={0}>
          <AccordionSummary
            expandIcon={<ExpandMoreIcon />}
            sx={{ px: 0 }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <TimelineIcon fontSize="small" color="action" />
              <Typography variant="subtitle2" sx={{
                fontWeight: 600
              }}>
                {tTimeline('timeline.title')}
              </Typography>
            </Box>
          </AccordionSummary>
          <AccordionDetails sx={{ px: 0, pt: 0 }}>
            <TimelineVisualization
              chatId={alert.chatId}
              compact
              highlightEventId={`alert-${alert.id}`}
              onExpand={() => navigate({ to: `/timeline/${alert.chatId}` })}
            />
          </AccordionDetails>
        </Accordion>

        {/* Actions */}
        {isActive && (
          <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
            <Tooltip title={t('alertCard.actions.markAsRead')}>
              <IconButton
                size="small"
                onClick={() => updateStatusMutation.mutate('acknowledged')}
                disabled={updateStatusMutation.isPending}
                sx={{ color: 'success.main' }}
              >
                <MarkAsReadIcon />
              </IconButton>
            </Tooltip>
          </Box>
        )}

        {/* Marked as read timestamp */}
        {alert.acknowledgedAt && (
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              mt: 1,
              display: 'block'
            }}>
            {t('alertCard.markedAsReadAt', {
              time: new Date(alert.acknowledgedAt).toLocaleString(),
            })}
          </Typography>
        )}
      </Box>
    </AnimatedCard>
  );
}
