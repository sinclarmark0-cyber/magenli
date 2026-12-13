import { Box, Typography, LinearProgress, useTheme } from '@mui/material';
import { useTranslation } from 'react-i18next';

interface SeverityIndicatorProps {
  severity: number; // 1-10
  showLabel?: boolean;
  size?: 'small' | 'medium' | 'large';
}

export function SeverityIndicator({ severity, showLabel = true, size = 'medium' }: SeverityIndicatorProps) {
  const { t } = useTranslation('behavioralAlerts');
  const theme = useTheme();

  // Calculate color based on severity (green -> yellow -> red gradient)
  const getColor = () => {
    if (severity <= 3) return theme.palette.success.main;
    if (severity <= 6) return theme.palette.warning.main;
    if (severity <= 8) return theme.palette.error.light;
    return theme.palette.error.main;
  };

  // Get severity level text
  const getSeverityLevel = (): string => {
    if (severity <= 3) return t('severityLevels.low');
    if (severity <= 6) return t('severityLevels.medium');
    if (severity <= 8) return t('severityLevels.high');
    return t('severityLevels.critical');
  };

  const height = size === 'small' ? 6 : size === 'medium' ? 8 : 12;

  return (
    <Box sx={{ width: '100%' }}>
      {showLabel && (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
          <Typography
            variant={size === 'small' ? 'caption' : 'body2'}
            sx={{
              color: "text.secondary",
              fontWeight: 600
            }}>
            {getSeverityLevel()}
          </Typography>
          <Typography
            variant={size === 'small' ? 'caption' : 'body2'}
            sx={{
              fontWeight: 700,
              color: getColor()
            }}>
            {severity}/10
          </Typography>
        </Box>
      )}
      <LinearProgress
        variant="determinate"
        value={(severity / 10) * 100}
        sx={{
          height,
          borderRadius: 4,
          backgroundColor: theme.palette.mode === 'light' ? 'grey.200' : 'grey.800',
          '& .MuiLinearProgress-bar': {
            backgroundColor: getColor(),
            borderRadius: 4,
          },
        }}
      />
    </Box>
  );
}
