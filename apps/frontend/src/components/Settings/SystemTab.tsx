/**
 * System settings tab - rate limits, retention, and danger zone operations.
 */
import {
  Box,
  Typography,
  TextField,
  Stack,
  Button,
  Alert,
  AlertTitle,
  Fade,
  CircularProgress,
} from '@mui/material';
import { Settings, Delete, Warning, Refresh } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { AnimatedCard } from '../ui/AnimatedCard';
import { SettingsTabProps } from './types';

interface SystemTabProps extends SettingsTabProps {
  /** Whether delete operation is pending */
  isDeleting?: boolean;
  /** Whether delete was successful (for success message) */
  deleteSuccess?: boolean;
  /** Whether delete failed (for error message) */
  deleteError?: boolean;
  /** Handler to open the delete confirmation dialog */
  onDeleteClick?: () => void;
  /** Handler to open the delete account confirmation dialog */
  onDeleteAccountClick?: () => void;
  /** Whether account deletion is pending */
  isDeletingAccount?: boolean;
  /** Handler to open the regenerate QR confirmation dialog */
  onRegenerateQrClick?: () => void;
  /** Whether QR regenerate is pending */
  isRegeneratingQr?: boolean;
  /** Whether QR regenerate was successful */
  regenerateQrSuccess?: boolean;
  /** Whether QR regenerate failed */
  regenerateQrError?: boolean;
}

export function SystemTab({
  formData,
  onFormChange,
  isDeleting = false,
  deleteSuccess = false,
  deleteError = false,
  onDeleteClick,
  onDeleteAccountClick,
  isDeletingAccount = false,
  onRegenerateQrClick,
  isRegeneratingQr = false,
  regenerateQrSuccess = false,
  regenerateQrError = false,
}: SystemTabProps) {
  const { t } = useTranslation('settings');

  /**
   * Safely parse a string value to a number for form fields.
   * Clamps the value between minValue and maxValue.
   */
  const handleNumberChange = (
    field: 'retentionDays',
    value: string,
    minValue: number,
    maxValue: number,
  ) => {
    const parsed = parseInt(value, 10);
    // Allow empty input during typing, fallback to min on invalid
    const validValue = isNaN(parsed) ? minValue : parsed;
    // Clamp between min and max bounds
    const clampedValue = Math.min(Math.max(validValue, minValue), maxValue);
    onFormChange({ [field]: clampedValue });
  };

  return (
    <Stack spacing={3} sx={{ px: 3, pb: 3 }}>
      {/* Delete Success/Error Messages */}
      {deleteSuccess && (
        <Fade in={true}>
          <Alert severity="success">{t('advanced.deleteSuccessMessage')}</Alert>
        </Fade>
      )}

      {deleteError && (
        <Fade in={true}>
          <Alert severity="error">{t('advanced.deleteError')}</Alert>
        </Fade>
      )}

      {/* System Settings Card */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 3 }}>
            <Settings sx={{ mr: 1.5, color: 'primary.main' }} />
            <Typography variant="h6">{t('system.systemSettings')}</Typography>
          </Box>

          <TextField
            fullWidth
            type="number"
            label={t('system.retentionDays')}
            helperText={t('system.retentionDaysHelp')}
            value={formData.retentionDays ?? 15}
            onChange={(e) => handleNumberChange('retentionDays', e.target.value, 1, 365)}
            margin="normal"
            slotProps={{
              htmlInput: { min: 1, max: 365 }
            }}
          />
        </Box>
      </AnimatedCard>

      {/* WhatsApp Connection Card */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Refresh sx={{ mr: 1.5, color: 'primary.main' }} />
            <Typography variant="h6">{t('system.whatsappConnection')}</Typography>
          </Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 2
            }}>
            {t('system.regenerateQrDescription')}
          </Typography>
          <Button
            variant="outlined"
            color="primary"
            size="large"
            startIcon={isRegeneratingQr ? <CircularProgress size={20} /> : <Refresh />}
            onClick={onRegenerateQrClick}
            disabled={isRegeneratingQr}
          >
            {isRegeneratingQr ? t('system.regeneratingQr') : t('system.regenerateQrCode')}
          </Button>
          {regenerateQrSuccess && (
            <Fade in={true}>
              <Alert severity="success" sx={{ mt: 2 }}>
                {t('system.regenerateQrSuccess')}
              </Alert>
            </Fade>
          )}
          {regenerateQrError && (
            <Fade in={true}>
              <Alert severity="error" sx={{ mt: 2 }}>
                {t('system.regenerateQrError')}
              </Alert>
            </Fade>
          )}
        </Box>
      </AnimatedCard>

      {/* Danger Zone Card */}
      <AnimatedCard
        hoverEffect={false}
        sx={{
          border: '1px solid',
          borderColor: 'error.light',
          backgroundColor: 'error.contrastText',
        }}
      >
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Warning sx={{ color: 'error.main', mr: 1.5 }} />
            <Typography variant="h6" sx={{
              color: "error.main"
            }}>
              {t('advanced.dangerZone')}
            </Typography>
          </Box>

          <Alert severity="warning" sx={{ mb: 3 }}>
            <AlertTitle>{t('advanced.warning')}</AlertTitle>
            {t('advanced.warningMessage')}
          </Alert>

          <Box>
            <Typography variant="subtitle1" gutterBottom sx={{
              fontWeight: 600
            }}>
              {t('advanced.deleteAllMessages')}
            </Typography>
            <Typography
              variant="body2"
              sx={{
                color: "text.secondary",
                mb: 2
              }}>
              {t('advanced.deleteWarning')}
            </Typography>
            <Button
              variant="outlined"
              color="error"
              size="large"
              startIcon={<Delete />}
              onClick={onDeleteClick}
              disabled={isDeleting}
            >
              {isDeleting ? t('advanced.deleting') : t('advanced.deleteButton')}
            </Button>
          </Box>
        </Box>
      </AnimatedCard>

      {/* Delete Account Section - SEPARATE CARD */}
      <AnimatedCard
        hoverEffect={false}
        sx={{
          border: '1px solid',
          borderColor: 'error.light',
          backgroundColor: 'error.contrastText',
        }}
      >
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Warning sx={{ color: 'error.main', mr: 1.5 }} />
            <Typography variant="h6" sx={{
              color: "error.main"
            }}>
              {t('advanced.deleteAccountTitle')}
            </Typography>
          </Box>

          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 2
            }}>
            {t('advanced.deleteAccountDescription')}
          </Typography>

          <Button
            variant="contained"
            color="error"
            size="large"
            startIcon={<Delete />}
            onClick={onDeleteAccountClick}
            disabled={isDeletingAccount}
          >
            {isDeletingAccount ? t('advanced.deletingAccount') : t('advanced.deleteAccountButton')}
          </Button>
        </Box>
      </AnimatedCard>
    </Stack>
  );
}
