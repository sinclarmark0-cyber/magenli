/**
 * Auto-delete harmful messages settings section.
 */
import {
  Box,
  Typography,
  FormControlLabel,
  Checkbox,
  Slider,
} from '@mui/material';
import { AutoDelete } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { AnimatedCard } from '../ui/AnimatedCard';

interface AutoDeleteSectionProps {
  /** Whether auto-delete harmful messages is enabled */
  autoDeleteHarmful?: boolean;
  /** Callback when auto-delete harmful messages setting changes */
  onAutoDeleteHarmfulChange?: (enabled: boolean) => void;
  /** Auto-delete confidence threshold */
  autoDeleteThreshold?: number;
  /** Callback when auto-delete threshold changes */
  onAutoDeleteThresholdChange?: (threshold: number) => void;
}

export function AutoDeleteSection({
  autoDeleteHarmful = false,
  onAutoDeleteHarmfulChange,
  autoDeleteThreshold = 85,
  onAutoDeleteThresholdChange,
}: AutoDeleteSectionProps) {
  const { t } = useTranslation('settings');

  return (
    <AnimatedCard hoverEffect={false}>
      <Box sx={{ p: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
          <AutoDelete sx={{ mr: 1.5, color: 'primary.main' }} />
          <Typography variant="h6">
            {t('notifications.autoDeleteSectionTitle', { defaultValue: 'Automatic Protection' })}
          </Typography>
        </Box>

        <Typography
          variant="body2"
          sx={{
            color: "text.secondary",
            mb: 2
          }}>
          {t('notifications.autoDeleteSectionDescription', { defaultValue: 'Automatically remove harmful messages when they are detected.' })}
        </Typography>

        <FormControlLabel
          control={
            <Checkbox
              checked={autoDeleteHarmful}
              onChange={(e) => onAutoDeleteHarmfulChange?.(e.target.checked)}
            />
          }
          label={t('notifications.autoDeleteHarmful')}
        />
        <Typography
          variant="caption"
          sx={{
            color: "text.secondary",
            display: 'block',
            ml: 4
          }}>
          {t('notifications.autoDeleteHarmfulHelp')}
        </Typography>

        {autoDeleteHarmful && (
          <Box
            sx={{ mt: 3, mb: 2, ml: 4, px: 3, border: '1px solid', borderColor: 'info.main', borderRadius: 1 }}
          >
            <Typography gutterBottom>
              {t('notifications.autoDeleteThreshold', {
                value: autoDeleteThreshold || 85,
              })}
            </Typography>
            <Slider
              value={autoDeleteThreshold || 85}
              onChange={(_, value) => onAutoDeleteThresholdChange?.(value as number)}
              min={0}
              max={100}
              marks={[
                { value: 0, label: '0%' },
                { value: 50, label: '50%' },
                { value: 100, label: '100%' },
              ]}
              valueLabelDisplay="auto"
              sx={{ px: 3 }}
            />
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>
              {t('notifications.autoDeleteThresholdHelp')}
            </Typography>
          </Box>
        )}
      </Box>
    </AnimatedCard>
  );
}
