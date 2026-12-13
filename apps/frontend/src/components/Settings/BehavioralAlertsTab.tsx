/**
 * Behavioral Alerts settings tab - enable/disable and minimum messages configuration.
 */
import {
  Box,
  Typography,
  Slider,
  FormControlLabel,
  Switch,
  Stack,
  Alert,
} from '@mui/material';
import { Security, Message } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { AnimatedCard } from '../ui/AnimatedCard';
import { SettingsTabProps } from './types';

export function BehavioralAlertsTab({ formData, onFormChange }: SettingsTabProps) {
  const { t } = useTranslation('settings');

  const isEnabled = formData.enableBehavioralAlerts ?? false;

  return (
    <Stack spacing={3} sx={{ px: 3, pb: 3 }}>
      {/* Enable/Disable Toggle */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Security sx={{ mr: 1.5, color: 'primary.main' }} />
            <Typography variant="h6">{t('behavioralAlertsSettings.title')}</Typography>
          </Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 2
            }}>
            {t('behavioralAlertsSettings.description')}
          </Typography>

          <FormControlLabel
            control={
              <Switch
                checked={isEnabled}
                onChange={(e) => onFormChange({ enableBehavioralAlerts: e.target.checked })}
              />
            }
            label={t('behavioralAlertsSettings.enableToggle')}
          />

          {isEnabled && (
            <Alert severity="info" sx={{ mt: 2 }}>
              {t('behavioralAlertsSettings.enabledInfo')}
            </Alert>
          )}
        </Box>
      </AnimatedCard>

      {/* Minimum Messages */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Message sx={{ mr: 1.5, color: 'info.main' }} />
            <Typography variant="h6">{t('behavioralAlertsSettings.minMessagesTitle')}</Typography>
          </Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 3
            }}>
            {t('behavioralAlertsSettings.minMessagesDescription')}
          </Typography>

          <Box sx={{ px: 1 }}>
            <Typography gutterBottom>
              {t('behavioralAlertsSettings.minMessagesValue', {
                value: formData.behavioralAlertMinMessages ?? 20,
              })}
            </Typography>
            <Slider
              value={formData.behavioralAlertMinMessages ?? 20}
              onChange={(_, value) =>
                onFormChange({ behavioralAlertMinMessages: value as number })
              }
              min={10}
              max={100}
              step={5}
              marks={[
                { value: 10, label: '10' },
                { value: 20, label: '20' },
                { value: 50, label: '50' },
                { value: 100, label: '100' },
              ]}
              valueLabelDisplay="auto"
              disabled={!isEnabled}
            />
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>
              {t('behavioralAlertsSettings.minMessagesHelp')}
            </Typography>
          </Box>

          {!isEnabled && (
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                mt: 2,
                display: 'block'
              }}>
              {t('behavioralAlertsSettings.enableFirst')}
            </Typography>
          )}
        </Box>
      </AnimatedCard>
    </Stack>
  );
}
