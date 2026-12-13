import { Chip } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { designTokens } from '../../theme';

interface PatternBadgeProps {
  pattern: string;
  size?: 'small' | 'medium';
}

const PATTERN_COLORS: Record<string, { bg: string; text: string }> = {
  GROOMING: { bg: designTokens.colors.error.main, text: '#fff' },
  MANIPULATION: { bg: designTokens.colors.warning.main, text: '#fff' },
  ESCALATION: { bg: designTokens.colors.error.light, text: '#fff' },
  ISOLATION: { bg: designTokens.colors.warning.dark, text: '#fff' },
  CONTROLLING: { bg: '#9333EA', text: '#fff' }, // Purple
  EMOTIONAL_ABUSE: { bg: designTokens.colors.error.dark, text: '#fff' },
  PEER_PRESSURE: { bg: designTokens.colors.warning.light, text: '#000' },
  INAPPROPRIATE_CONTACT: { bg: '#EC4899', text: '#fff' }, // Pink
};

export function PatternBadge({ pattern, size = 'medium' }: PatternBadgeProps) {
  const { t } = useTranslation('behavioralAlerts');

  const colors = PATTERN_COLORS[pattern] || { bg: designTokens.colors.info.main, text: '#fff' };

  return (
    <Chip
      label={t(`patterns.${pattern}`)}
      size={size}
      sx={{
        backgroundColor: colors.bg,
        color: colors.text,
        fontWeight: 600,
        fontSize: size === 'small' ? '0.75rem' : '0.875rem',
      }}
    />
  );
}
