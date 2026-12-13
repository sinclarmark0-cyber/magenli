import { useState, useMemo } from 'react';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Tooltip,
  IconButton,
  Skeleton,
  Chip,
  useTheme,
} from '@mui/material';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive';
import { timelineApi, TimelineData, TimelineRange } from '../../services/api';
import { designTokens } from '../../theme';
import { useAccountStore } from '../../store/accountStore';

interface TimelineVisualizationProps {
  chatId: string;
  compact?: boolean;
  highlightEventId?: string;
  onMarkerClick?: (event: TimelineEvent) => void;
  onExpand?: () => void;
  initialRange?: TimelineRange;
}

export interface TimelineEvent {
  id: string;
  type: 'detection' | 'alert' | 'anomaly' | 'first_message';
  date: string;
  severity?: number;
  description?: string;
  riskScore?: number;
}

const getMarkerColor = (type: TimelineEvent['type'], severity?: number): string => {
  switch (type) {
    case 'detection':
      return designTokens.colors.warning.main;
    case 'alert':
      return severity && severity >= 7
        ? designTokens.colors.error.main
        : designTokens.colors.warning.main;
    case 'anomaly':
      return '#F97316'; // Orange
    case 'first_message':
      return designTokens.colors.primary.main;
    default:
      return designTokens.colors.info.main;
  }
};

const getMarkerIcon = (type: TimelineEvent['type']) => {
  switch (type) {
    case 'detection':
      return <WarningAmberIcon sx={{ fontSize: 14 }} />;
    case 'alert':
      return <ReportProblemIcon sx={{ fontSize: 14 }} />;
    case 'anomaly':
      return <NotificationsActiveIcon sx={{ fontSize: 14 }} />;
    case 'first_message':
      return <ChatBubbleOutlineIcon sx={{ fontSize: 14 }} />;
    default:
      return null;
  }
};

interface TimelineMarkerProps {
  event: TimelineEvent;
  isHighlighted: boolean;
  onClick?: () => void;
  compact?: boolean;
}

const TimelineMarker = ({ event, isHighlighted, onClick, compact }: TimelineMarkerProps) => {
  const { t } = useTranslation('timeline');
  const color = getMarkerColor(event.type, event.severity);
  const icon = getMarkerIcon(event.type);

  const tooltipContent = (
    <Box sx={{ p: 0.5 }}>
      <Typography variant="caption" sx={{
        fontWeight: 600
      }}>
        {t(`timeline.${event.type}`)}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          display: "block",
          color: "text.secondary"
        }}>
        {new Date(event.date).toLocaleDateString()}
      </Typography>
      {event.description && (
        <Typography
          variant="caption"
          sx={{
            display: "block",
            mt: 0.5
          }}>
          {event.description}
        </Typography>
      )}
    </Box>
  );

  return (
    <Tooltip title={tooltipContent} arrow placement="top">
      <Box
        component={motion.div}
        whileHover={{ scale: 1.2 }}
        whileTap={{ scale: 0.9 }}
        onClick={onClick}
        sx={{
          position: 'absolute',
          top: '50%',
          transform: 'translateY(-50%)',
          width: compact ? 16 : 24,
          height: compact ? 16 : 24,
          borderRadius: '50%',
          backgroundColor: color,
          border: isHighlighted ? '3px solid' : '2px solid',
          borderColor: isHighlighted ? 'white' : 'rgba(255,255,255,0.8)',
          boxShadow: isHighlighted
            ? `0 0 0 3px ${color}, 0 2px 8px rgba(0,0,0,0.2)`
            : '0 2px 4px rgba(0,0,0,0.2)',
          cursor: onClick ? 'pointer' : 'default',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'white',
          zIndex: isHighlighted ? 10 : 1,
        }}
      >
        {!compact && icon}
      </Box>
    </Tooltip>
  );
};

export function TimelineVisualization({
  chatId,
  compact = false,
  highlightEventId,
  onMarkerClick,
  onExpand,
  initialRange = '30d',
}: TimelineVisualizationProps) {
  const { t, i18n } = useTranslation('timeline');
  const theme = useTheme();
  const { selectedAccountId } = useAccountStore();
  const [range] = useState<TimelineRange>(initialRange);

  const { data, isLoading, error } = useQuery({
    queryKey: ['timelineData', selectedAccountId, chatId, range],
    queryFn: () => timelineApi.getTimelineData(chatId, range),
    enabled: !!selectedAccountId && !!chatId,
    staleTime: 5 * 60 * 1000,
  });

  // Transform data points into timeline events
  const events = useMemo<TimelineEvent[]>(() => {
    if (!data?.dataPoints) return [];

    const eventList: TimelineEvent[] = [];

    // Add first message marker if we have data
    if (data.firstMessageDate) {
      eventList.push({
        id: 'first-message',
        type: 'first_message',
        date: data.firstMessageDate,
        description: t('timeline.firstMessage'),
      });
    }

    // Add events for each day with detections or patterns
    data.dataPoints.forEach((point, index) => {
      if (point.detectionCount > 0) {
        eventList.push({
          id: `detection-${index}`,
          type: 'detection',
          date: point.date,
          riskScore: point.riskScore,
          description: `${point.detectionCount} detection(s), Risk: ${point.riskScore.toFixed(0)}`,
        });
      }

      if (point.patterns.length > 0) {
        eventList.push({
          id: `alert-${index}`,
          type: 'alert',
          date: point.date,
          severity: 7, // Default high severity for alerts
          description: point.patterns.join(', '),
        });
      }
    });

    return eventList.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
  }, [data, t]);

  // Calculate timeline range and positions
  const { minDate, maxDate, getPosition } = useMemo(() => {
    if (events.length === 0) {
      const now = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 30);
      return {
        minDate: start,
        maxDate: now,
        getPosition: () => 0,
      };
    }

    const dates = events.map((e) => new Date(e.date).getTime());
    const min = Math.min(...dates);
    const max = Math.max(...dates);
    const range = max - min || 1; // Prevent division by zero

    return {
      minDate: new Date(min),
      maxDate: new Date(max),
      getPosition: (date: string) => {
        const time = new Date(date).getTime();
        return ((time - min) / range) * 100;
      },
    };
  }, [events]);

  if (isLoading) {
    return (
      <Card sx={{ height: compact ? 'auto' : '100%' }}>
        <CardContent>
          <Skeleton variant="text" width={120} />
          <Skeleton variant="rectangular" height={compact ? 40 : 80} sx={{ mt: 1 }} />
        </CardContent>
      </Card>
    );
  }

  if (error || !data) {
    return (
      <Card sx={{ height: compact ? 'auto' : '100%' }}>
        <CardContent>
          <Typography color="error">{t('timeline.noData')}</Typography>
        </CardContent>
      </Card>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <Card sx={{ height: compact ? 'auto' : '100%' }}>
        <CardContent sx={{ py: compact ? 1.5 : 2 }}>
          {/* Header */}
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              mb: compact ? 1 : 2,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant={compact ? 'subtitle2' : 'subtitle1'} sx={{
                fontWeight: 600
              }}>
                {t('timeline.title')}
              </Typography>
              {events.length > 0 && (
                <Chip
                  size="small"
                  label={`${events.length} events`}
                  sx={{
                    height: 20,
                    fontSize: '0.7rem',
                    backgroundColor: 'rgba(0,0,0,0.05)',
                  }}
                />
              )}
            </Box>

            {onExpand && (
              <IconButton onClick={onExpand} size="small">
                <OpenInFullIcon fontSize="small" />
              </IconButton>
            )}
          </Box>

          {/* Timeline Track */}
          <Box
            sx={{
              position: 'relative',
              height: compact ? 40 : 60,
              backgroundColor: 'rgba(0,0,0,0.03)',
              borderRadius: 2,
              overflow: 'hidden',
            }}
          >
            {/* Background gradient based on risk progression */}
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                background: `linear-gradient(90deg, 
                  ${designTokens.colors.success.main}10 0%, 
                  ${designTokens.colors.warning.main}10 50%, 
                  ${designTokens.colors.error.main}10 100%)`,
                opacity: 0.5,
              }}
            />

            {/* Center line */}
            <Box
              sx={{
                position: 'absolute',
                top: '50%',
                left: 16,
                right: 16,
                height: 2,
                backgroundColor: 'rgba(0,0,0,0.1)',
                borderRadius: 1,
                transform: 'translateY(-50%)',
              }}
            />

            {/* Event markers */}
            {events.map((event) => (
              <Box
                key={event.id}
                sx={{
                  position: 'absolute',
                  left: `calc(16px + ${getPosition(event.date)}% * (100% - 32px) / 100)`,
                }}
              >
                <TimelineMarker
                  event={event}
                  isHighlighted={event.id === highlightEventId}
                  onClick={() => onMarkerClick?.(event)}
                  compact={compact}
                />
              </Box>
            ))}
          </Box>

          {/* Date labels */}
          {!compact && (
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                mt: 1,
                px: 1,
              }}
            >
              <Typography variant="caption" sx={{
                color: "text.secondary"
              }}>
                {minDate.toLocaleDateString(i18n.language, {
                  month: 'short',
                  day: 'numeric',
                })}
              </Typography>
              <Typography variant="caption" sx={{
                color: "text.secondary"
              }}>
                {maxDate.toLocaleDateString(i18n.language, {
                  month: 'short',
                  day: 'numeric',
                })}
              </Typography>
            </Box>
          )}

          {/* Legend (non-compact only) */}
          {!compact && events.length > 0 && (
            <Box
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 2,
                mt: 2,
                pt: 1.5,
                borderTop: '1px solid rgba(0,0,0,0.08)',
              }}
            >
              {[
                { type: 'detection', label: t('timeline.detection') },
                { type: 'alert', label: t('timeline.alert') },
                { type: 'first_message', label: t('timeline.firstMessage') },
              ].map(({ type, label }) => (
                <Box key={type} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Box
                    sx={{
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      backgroundColor: getMarkerColor(type as TimelineEvent['type']),
                    }}
                  />
                  <Typography variant="caption" sx={{
                    color: "text.secondary"
                  }}>
                    {label}
                  </Typography>
                </Box>
              ))}
            </Box>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

export default TimelineVisualization;
