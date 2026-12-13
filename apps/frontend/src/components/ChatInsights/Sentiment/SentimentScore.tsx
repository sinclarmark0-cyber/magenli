import { Box, Typography } from '@mui/material';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { designTokens } from '../../../theme';

interface SentimentScoreProps {
  score: number;
  size?: 'small' | 'medium' | 'large';
  showLabel?: boolean;
}

/**
 * Circular sentiment score display with color-coded background.
 * Colors: green (+30 and above), yellow (-30 to +30), red (-30 and below)
 */
export function SentimentScore({ score, size = 'medium', showLabel = false }: SentimentScoreProps) {
  const { t } = useTranslation('chatInsights');

  const getSentimentColor = (value: number) => {
    if (value > 30) return designTokens.colors.success.main; // Green
    if (value < -30) return designTokens.colors.error.main; // Red
    return designTokens.colors.warning.main; // Yellow
  };

  const getSentimentLabel = (value: number) => {
    if (value > 30) return t('sentiment.positive');
    if (value < -30) return t('sentiment.negative');
    return t('sentiment.neutral');
  };

  const sizeConfig = {
    small: { boxSize: 48, fontSize: '0.875rem', labelSize: '0.65rem' },
    medium: { boxSize: 64, fontSize: '1.125rem', labelSize: '0.75rem' },
    large: { boxSize: 80, fontSize: '1.5rem', labelSize: '0.875rem' },
  };

  const config = sizeConfig[size];
  const color = getSentimentColor(score);

  return (
    <Box
      component={motion.div}
      initial={{ scale: 0.8, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 0.5,
      }}
    >
      <Box
        sx={{
          width: config.boxSize,
          height: config.boxSize,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color,
          color: 'white',
          fontWeight: 700,
          fontSize: config.fontSize,
          boxShadow: `0 4px 12px ${color}40`,
          transition: `all ${designTokens.transitions.normal}`,
        }}
        role="meter"
        aria-valuenow={score}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-label={`${t('sentiment.score')}: ${score}`}
      >
        {score > 0 ? `+${score}` : score}
      </Box>
      {showLabel && (
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            fontSize: config.labelSize,
            fontWeight: 500,
          }}
        >
          {getSentimentLabel(score)}
        </Typography>
      )}
    </Box>
  );
}
