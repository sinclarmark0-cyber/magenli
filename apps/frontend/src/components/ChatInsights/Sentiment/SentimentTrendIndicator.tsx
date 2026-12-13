import { Box, Typography, Tooltip } from '@mui/material';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import TrendingFlatIcon from '@mui/icons-material/TrendingFlat';
import { motion, type TargetAndTransition } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { designTokens } from '../../../theme';

type TrendDirection = 'improving' | 'stable' | 'declining' | string;

interface SentimentTrendIndicatorProps {
  trend: TrendDirection | undefined;
  showLabel?: boolean;
  size?: 'small' | 'medium' | 'large';
  href?: string;
}

interface TrendConfig {
  Icon: typeof TrendingUpIcon;
  color: string;
  label: string;
  animation: TargetAndTransition;
}

/**
 * Trend indicator with animated arrow icons.
 * ↑ improving (green), → stable (yellow), ↓ declining (red)
 */
export function SentimentTrendIndicator({
  trend,
  showLabel = true,
  size = 'medium',
  href,
}: SentimentTrendIndicatorProps) {
  const { t } = useTranslation('chatInsights');

  if (!trend) return null;

  const trendConfig: Record<string, TrendConfig> = {
    improving: {
      Icon: TrendingUpIcon,
      color: designTokens.colors.success.main,
      label: t('trend.improving'),
      animation: { y: [0, -3, 0] },
    },
    stable: {
      Icon: TrendingFlatIcon,
      color: designTokens.colors.warning.main,
      label: t('trend.stable'),
      animation: { x: [0, 3, 0, -3, 0] },
    },
    declining: {
      Icon: TrendingDownIcon,
      color: designTokens.colors.error.main,
      label: t('trend.declining'),
      animation: { y: [0, 3, 0] },
    },
  };

  const sizeConfig = {
    small: { iconSize: 18, fontSize: '0.75rem' },
    medium: { iconSize: 22, fontSize: '0.875rem' },
    large: { iconSize: 28, fontSize: '1rem' },
  };

  // Normalize trend value (API might return different cases)
  const normalizedTrend = trend.toLowerCase();
  const config = trendConfig[normalizedTrend] || trendConfig.stable;
  const sizeStyles = sizeConfig[size];
  const { Icon, color, label, animation } = config;

  return (
    <Tooltip title={href ? t('viewNegativeMessages') : label} placement="top">
      <Box
        component={href ? Link : 'div'}
        to={href}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          px: 1,
          py: 0.5,
          borderRadius: 2,
          backgroundColor: `${color}15`,
          border: `1px solid ${color}30`,
          textDecoration: 'none',
          cursor: href ? 'pointer' : 'default',
          '&:hover': href
            ? {
                backgroundColor: `${color}25`,
                borderColor: `${color}60`,
              }
            : undefined,
        }}
      >
        <motion.div
          animate={animation}
          transition={{
            duration: 1.5,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          style={{ display: 'flex', alignItems: 'center' }}
        >
          <Icon
            sx={{
              fontSize: sizeStyles.iconSize,
              color,
            }}
            aria-hidden="true"
          />
        </motion.div>
        {showLabel && (
          <Typography
            variant="caption"
            sx={{
              color,
              fontSize: sizeStyles.fontSize,
              fontWeight: 600,
            }}
          >
            {label}
          </Typography>
        )}
      </Box>
    </Tooltip>
  );
}
