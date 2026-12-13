/**
 * Chat Insights settings tab - enable/disable, schedule, and history configuration.
 */
import {
  Box,
  Typography,
  Slider,
  FormControlLabel,
  Switch,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Stack,
  Alert,
} from '@mui/material';
import { Psychology, Schedule, History } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { MAX_HISTORY_MESSAGES_FOR_ANALYSIS } from '../../constants/analysis-limits';
import { AnimatedCard } from '../ui/AnimatedCard';
import { SettingsTabProps } from './types';

const MIN_HISTORY_MESSAGES = 50;
const MAX_HISTORY_MESSAGES = MAX_HISTORY_MESSAGES_FOR_ANALYSIS;

const SCHEDULE_OPTIONS = [
  { value: 'daily', labelKey: 'chatInsightsSettings.scheduleDaily' },
  { value: 'weekly', labelKey: 'chatInsightsSettings.scheduleWeekly' },
];

export function ChatInsightsTab({ formData, onFormChange }: SettingsTabProps) {
  const { t } = useTranslation('settings');

  const isEnabled = formData.enableChatInsights ?? false;
  const scheduleValue =
    formData.chatInsightsSchedule === 'hourly' || !formData.chatInsightsSchedule
      ? 'daily'
      : formData.chatInsightsSchedule;

  return (
    <Stack spacing={3} sx={{ px: 3, pb: 3 }}>
      {/* Enable/Disable Toggle */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Psychology sx={{ mr: 1.5, color: 'primary.main' }} />
            <Typography variant="h6">{t('chatInsightsSettings.title')}</Typography>
          </Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 2
            }}>
            {t('chatInsightsSettings.description')}
          </Typography>

          <FormControlLabel
            control={
              <Switch
                checked={isEnabled}
                onChange={(e) => onFormChange({ enableChatInsights: e.target.checked })}
              />
            }
            label={t('chatInsightsSettings.enableToggle')}
          />

          {isEnabled && (
            <Alert severity="info" sx={{ mt: 2 }}>
              {t('chatInsightsSettings.enabledInfo')}
            </Alert>
          )}
        </Box>
      </AnimatedCard>

      {/* Schedule Configuration */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Schedule sx={{ mr: 1.5, color: 'secondary.main' }} />
            <Typography variant="h6">{t('chatInsightsSettings.scheduleTitle')}</Typography>
          </Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 3
            }}>
            {t('chatInsightsSettings.scheduleDescription')}
          </Typography>

          <FormControl fullWidth disabled={!isEnabled}>
            <InputLabel id="chat-insights-schedule-label">
              {t('chatInsightsSettings.scheduleLabel')}
            </InputLabel>
            <Select
              labelId="chat-insights-schedule-label"
              value={scheduleValue}
              label={t('chatInsightsSettings.scheduleLabel')}
              onChange={(e) => onFormChange({ chatInsightsSchedule: e.target.value })}
            >
              {SCHEDULE_OPTIONS.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {!isEnabled && (
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                mt: 1,
                display: 'block'
              }}>
              {t('chatInsightsSettings.enableFirst')}
            </Typography>
          )}
        </Box>
      </AnimatedCard>

      {/* Max History Messages */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <History sx={{ mr: 1.5, color: 'secondary.main' }} />
            <Typography variant="h6">{t('chatInsightsSettings.historyTitle')}</Typography>
          </Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 3
            }}>
            {t('chatInsightsSettings.historyDescription')}
          </Typography>

          <Box sx={{ px: 1 }}>
            <Typography gutterBottom>
              {t('chatInsightsSettings.historyValue', {
                value: Math.min(
                  Math.max(formData.maxHistoryMessages ?? 300, MIN_HISTORY_MESSAGES),
                  MAX_HISTORY_MESSAGES,
                ),
              })}
            </Typography>
            <Slider
              value={Math.min(
                Math.max(formData.maxHistoryMessages ?? 300, MIN_HISTORY_MESSAGES),
                MAX_HISTORY_MESSAGES,
              )}
              onChange={(_, value) => onFormChange({ maxHistoryMessages: value as number })}
              min={MIN_HISTORY_MESSAGES}
              max={MAX_HISTORY_MESSAGES}
              step={50}
              marks={[
                { value: MIN_HISTORY_MESSAGES, label: String(MIN_HISTORY_MESSAGES) },
                { value: 300, label: '300' },
                { value: MAX_HISTORY_MESSAGES, label: String(MAX_HISTORY_MESSAGES) },
              ]}
              valueLabelDisplay="auto"
              disabled={!isEnabled}
            />
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>
              {t('chatInsightsSettings.historyHelp')}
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
              {t('chatInsightsSettings.enableFirst')}
            </Typography>
          )}
        </Box>
      </AnimatedCard>
    </Stack>
  );
}
