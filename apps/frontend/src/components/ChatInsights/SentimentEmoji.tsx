import React from 'react';
import { Box, Tooltip, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

export interface SentimentProps {
  sentiment?: {
    score: number;
    trend: 'improving' | 'stable' | 'declining' | null;
  };
  size?: 'small' | 'medium';
}

/**
 * SentimentEmoji component displays a sentiment emoji based on score and trend
 *
 * Score ranges:
 * - >= 30: 😊 (very positive)
 * - 10-29: 🙂 (positive)
 * - -10 to 9: 😐 (neutral)
 * - -30 to -11: 🙁 (negative)
 * - <= -31: 😞 (very negative)
 *
 * Trend indicators:
 * - improving: ✨ sparkle animation
 * - declining: ⚠️ warning icon
 * - stable: No modifier
 */
export function SentimentEmoji({ sentiment, size = 'small' }: SentimentProps) {
  const { t } = useTranslation('chatInsights');

  // Hide emoji entirely if sentiment is undefined
  if (!sentiment) {
    return null;
  }

  const { score, trend } = sentiment;

  // Determine emoji based on score
  const getEmoji = () => {
    if (score >= 30) return '😊';
    if (score >= 10) return '🙂';
    if (score >= -10) return '😐';
    if (score >= -30) return '🙁';
    return '😞';
  };

  // Get sentiment label for tooltip
  const getLabel = () => {
    if (score >= 30) return t('sentiment.veryPositive');
    if (score >= 10) return t('sentiment.positive');
    if (score >= -10) return t('sentiment.neutral');
    if (score >= -30) return t('sentiment.negative');
    return t('sentiment.veryNegative');
  };

  // Get trend indicator
  const getTrendIndicator = () => {
    if (trend === 'improving') {
      return <Typography component="span">✨</Typography>;
    }
    if (trend === 'declining') {
      return <Typography component="span">⚠️</Typography>;
    }
    return null;
  };

  // Get trend translation key
  const getTrendLabel = () => {
    if (trend === 'improving') return t('trend.improving');
    if (trend === 'declining') return t('trend.declining');
    return t('trend.stable');
  };

  const fontSize = size === 'small' ? '1.25rem' : '1.5rem';

  const tooltipTitle = trend
    ? t('sentiment.tooltipWithTrend', {
        label: getLabel(),
        score,
        trend: getTrendLabel(),
      })
    : t('sentiment.tooltip', {
        label: getLabel(),
        score,
      });

  return (
    <Tooltip title={tooltipTitle} arrow>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.25,
          cursor: 'default',
        }}
      >
        {getTrendIndicator()}
        <Typography
          component="span"
          sx={{
            fontSize,
            lineHeight: 1,
          }}
        >
          {getEmoji()}
        </Typography>
      </Box>
    </Tooltip>
  );
}
