import { Box, Typography, LinearProgress } from '@mui/material';
import SentimentSatisfiedAltIcon from '@mui/icons-material/SentimentSatisfiedAlt';
import SentimentNeutralIcon from '@mui/icons-material/SentimentNeutral';
import SentimentDissatisfiedIcon from '@mui/icons-material/SentimentDissatisfied';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { designTokens } from '../../../theme';

interface SentimentCountsProps {
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  variant?: 'compact' | 'detailed';
  negativeHref?: string;
}

interface CountItemProps {
  label: string;
  count: number;
  percentage: number;
  color: string;
  Icon: typeof SentimentSatisfiedAltIcon;
  variant: 'compact' | 'detailed';
  delay: number;
  href?: string;
}

function CountItem({ label, count, percentage, color, Icon, variant, delay, href }: CountItemProps) {
  if (variant === 'compact') {
    return (
      <Box
        component={motion.div}
        initial={{ opacity: 0, x: -10 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay }}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
        }}
      >
        <Icon sx={{ fontSize: 18, color }} />
        <Typography
          variant="caption"
          sx={{
            fontWeight: 600,
            color
          }}>
          {count}
        </Typography>
      </Box>
    );
  }

  return (
    <Box
      component={motion.div}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      sx={{ mb: 1.5 }}
    >
      <Box
        component={href ? Link : 'div'}
        to={href}
        sx={{
          display: 'block',
          borderRadius: 1,
          p: 0.5,
          mx: -0.5,
          textDecoration: 'none',
          cursor: href ? 'pointer' : 'default',
          '&:hover': href
            ? {
                bgcolor: 'action.hover',
              }
            : undefined,
        }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Icon sx={{ fontSize: 16, color }} />
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>
              {label}
            </Typography>
          </Box>
          <Typography
            variant="caption"
            sx={{
              fontWeight: 600,
              color
            }}>
            {count} ({percentage}%)
          </Typography>
        </Box>
        <LinearProgress
          variant="determinate"
          value={percentage}
          sx={{
            height: 6,
            borderRadius: 3,
            backgroundColor: `${color}20`,
            '& .MuiLinearProgress-bar': {
              backgroundColor: color,
              borderRadius: 3,
            },
          }}
        />
      </Box>
    </Box>
  );
}

/**
 * Displays sentiment message counts with optional progress bars.
 * Compact: icons + numbers in a row
 * Detailed: full progress bars with percentages
 */
export function SentimentCounts({
  positiveCount = 0,
  neutralCount = 0,
  negativeCount = 0,
  variant = 'detailed',
  negativeHref,
}: SentimentCountsProps) {
  const { t } = useTranslation('chatInsights');

  const total = positiveCount + neutralCount + negativeCount;

  if (total === 0) {
    return (
      <Typography variant="caption" sx={{
        color: "text.secondary"
      }}>
        {t('noSentimentData')}
      </Typography>
    );
  }

  const items = [
    {
      label: t('sentiment.positive'),
      count: positiveCount,
      percentage: Math.round((positiveCount / total) * 100),
      color: designTokens.colors.success.main,
      Icon: SentimentSatisfiedAltIcon,
    },
    {
      label: t('sentiment.neutral'),
      count: neutralCount,
      percentage: Math.round((neutralCount / total) * 100),
      color: designTokens.colors.warning.main,
      Icon: SentimentNeutralIcon,
    },
    {
      label: t('sentiment.negative'),
      count: negativeCount,
      percentage: Math.round((negativeCount / total) * 100),
      color: designTokens.colors.error.main,
      Icon: SentimentDissatisfiedIcon,
      href: negativeHref,
    },
  ].filter(item => item.count > 0);

  if (variant === 'compact') {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          px: 1.5,
          py: 0.75,
          borderRadius: 2,
          backgroundColor: 'rgba(0, 0, 0, 0.03)',
        }}
      >
        {items.map((item, index) => (
          <CountItem key={item.label} {...item} variant="compact" delay={index * 0.1} />
        ))}
      </Box>
    );
  }

  return (
    <Box>
      {items.map((item, index) => (
        <CountItem key={item.label} {...item} variant="detailed" delay={index * 0.1} />
      ))}
    </Box>
  );
}
