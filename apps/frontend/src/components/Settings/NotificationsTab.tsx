/**
 * Notifications settings tab - email alerts, push notifications, and disconnect notifications.
 */
import { useEffect, useState } from 'react';
import {
  Box,
  Typography,
  TextField,
  FormControlLabel,
  Switch,
  Alert,
  Stack,
  Button,
  CircularProgress,
  Chip,
  Divider,
  IconButton,
  InputAdornment,
  Link,
} from '@mui/material';
import { CheckCircle, Email, Send, Visibility, VisibilityOff } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatedCard } from '../ui/AnimatedCard';
import { AutoDeleteSection } from './AutoDeleteSection';
import { SettingsTabProps } from './types';
import { configApi } from '../../services/api';
import { useAccountStore } from '../../store/accountStore';

export function NotificationsTab({
  formData,
  onFormChange,
}: SettingsTabProps) {
  const { t } = useTranslation('settings');
  const { selectedAccountId } = useAccountStore();
  const queryClient = useQueryClient();
  const [emailError, setEmailError] = useState('');
  const [gmailEmailError, setGmailEmailError] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  const isGmailConnected = !!formData.gmailSenderEmail && !!formData.gmailAppPasswordSet;

  const testEmailMutation = useMutation({
    mutationFn: configApi.testEmail,
  });

  const saveGmailMutation = useMutation({
    mutationFn: (password?: string | null) =>
      configApi.updateConfig({
        gmailSenderEmail: formData.gmailSenderEmail || null,
        gmailAppPassword: password,
      }),
    onSuccess: (savedConfig) => {
      setAppPassword('');
      testEmailMutation.reset();
      if (selectedAccountId) {
        queryClient.setQueryData(['config', selectedAccountId], savedConfig);
      }
      queryClient.invalidateQueries({ queryKey: ['config'] });
    },
  });

  const disconnectGmailMutation = useMutation({
    mutationFn: () =>
      configApi.updateConfig({ gmailSenderEmail: null, gmailAppPassword: null }),
    onSuccess: (savedConfig) => {
      setAppPassword('');
      onFormChange({ gmailSenderEmail: savedConfig.gmailSenderEmail ?? '' }, { save: false });
      testEmailMutation.reset();
      if (selectedAccountId) {
        queryClient.setQueryData(['config', selectedAccountId], savedConfig);
      }
      queryClient.invalidateQueries({ queryKey: ['config'] });
    },
  });

  useEffect(() => {
    setAppPassword('');
    setShowPassword(false);
    saveGmailMutation.reset();
    disconnectGmailMutation.reset();
    testEmailMutation.reset();
  }, [selectedAccountId]);

  return (
    <Stack spacing={3} sx={{ px: 3, pb: 3 }}>
      {/* Automatic Protection - auto-delete harmful messages */}
      <AutoDeleteSection
        autoDeleteHarmful={formData.autoDeleteHarmful || false}
        onAutoDeleteHarmfulChange={(enabled) => onFormChange({ autoDeleteHarmful: enabled })}
        autoDeleteThreshold={formData.autoDeleteThreshold || 85}
        onAutoDeleteThresholdChange={(threshold) => onFormChange({ autoDeleteThreshold: threshold })}
      />

      {/* Email Alert Settings */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Email sx={{ mr: 1.5, color: 'primary.main' }} />
            <Typography variant="h6">{t('notifications.emailAlertSettings')}</Typography>
          </Box>

          <Box sx={{ mb: 2 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={formData.enableEmailAlerts ?? true}
                  onChange={(e) => onFormChange({ enableEmailAlerts: e.target.checked })}
                />
              }
              label={
                <Typography variant="body1">
                  {t('notifications.enableEmailAlerts')}
                </Typography>
              }
            />
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                display: 'block',
                ml: 4
              }}>
              {t('notifications.enableEmailAlertsHelp')}
            </Typography>
          </Box>

          {(formData.enableEmailAlerts ?? true) && (
            <Stack spacing={3} sx={{ mt: 2 }}>
              {/* Alert recipient */}
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                  {t('notifications.alertRecipientSectionTitle')}
                </Typography>
                <TextField
                  fullWidth
                  label={t('notifications.alertEmail')}
                  helperText={emailError || t('notifications.alertEmailHelp')}
                  value={formData.alertEmail || ''}
                  onChange={(e) => {
                    const value = e.target.value;
                    onFormChange({ alertEmail: value });

                    // Validate comma-separated emails
                    if (value.trim()) {
                      const emails = value.split(',').map(email => email.trim());
                      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                      const invalidEmails = emails.filter(email => email && !emailRegex.test(email));

                      if (invalidEmails.length > 0) {
                        setEmailError(`Invalid email address(es): ${invalidEmails.join(', ')}`);
                      } else {
                        setEmailError('');
                      }
                    } else {
                      setEmailError('');
                    }
                  }}
                  error={!!emailError}
                  margin="normal"
                  placeholder="email@example.com"
                />
              </Box>

              <Divider />

              {/* Gmail sender account */}
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1, flexWrap: 'wrap', gap: 1 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    {t('notifications.gmailSenderSectionTitle')}
                  </Typography>
                  <Chip
                    size="small"
                    icon={isGmailConnected ? <CheckCircle /> : undefined}
                    color={isGmailConnected ? 'success' : 'default'}
                    variant={isGmailConnected ? 'filled' : 'outlined'}
                    label={
                      isGmailConnected
                        ? t('notifications.gmailConnected', { email: formData.gmailSenderEmail })
                        : t('notifications.gmailNotConfigured')
                    }
                  />
                </Box>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  {t('notifications.gmailSenderDescription')}
                </Typography>

                <Stack spacing={2}>
                  <TextField
                    fullWidth
                    label={t('notifications.gmailSenderEmail')}
                    value={formData.gmailSenderEmail || ''}
                    onChange={(e) => {
                      const value = e.target.value;
                      onFormChange({ gmailSenderEmail: value });
                      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                      setGmailEmailError(
                        value.trim() && !emailRegex.test(value.trim())
                          ? t('notifications.invalidEmail')
                          : '',
                      );
                    }}
                    error={!!gmailEmailError}
                    helperText={gmailEmailError || t('notifications.gmailSenderEmailHelp')}
                    placeholder="you@gmail.com"
                    autoComplete="email"
                  />

                  <TextField
                    fullWidth
                    type={showPassword ? 'text' : 'password'}
                    label={t('notifications.gmailAppPassword')}
                    value={appPassword}
                    onChange={(e) => setAppPassword(e.target.value)}
                    placeholder={
                      formData.gmailAppPasswordSet
                        ? '•••• •••• •••• ••••'
                        : 'abcd efgh ijkl mnop'
                    }
                    helperText={
                      formData.gmailAppPasswordSet && !appPassword
                        ? t('notifications.gmailAppPasswordSavedHelp')
                        : t('notifications.gmailAppPasswordHelp')
                    }
                    autoComplete="new-password"
                    slotProps={{
                      input: {
                        endAdornment: (
                          <InputAdornment position="end">
                            <IconButton
                              onClick={() => setShowPassword((prev) => !prev)}
                              edge="end"
                              aria-label={showPassword ? t('notifications.hidePassword') : t('notifications.showPassword')}
                            >
                              {showPassword ? <VisibilityOff /> : <Visibility />}
                            </IconButton>
                          </InputAdornment>
                        ),
                      },
                    }}
                  />

                  <Box>
                    <Link
                      component="button"
                      type="button"
                      variant="body2"
                      onClick={() => setShowInstructions((prev) => !prev)}
                      sx={{ cursor: 'pointer' }}
                    >
                      {showInstructions
                        ? t('notifications.hideInstructions')
                        : t('notifications.showInstructions')}
                    </Link>
                    {showInstructions && (
                      <Alert severity="info" sx={{ mt: 1 }}>
                        <ol style={{ margin: 0, paddingInlineStart: 20 }}>
                          <li>{t('notifications.gmailInstructions.step1')}</li>
                          <li>
                            {t('notifications.gmailInstructions.step2')}{' '}
                            <Link
                              href="https://myaccount.google.com/apppasswords"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              myaccount.google.com/apppasswords
                            </Link>
                          </li>
                          <li>{t('notifications.gmailInstructions.step3')}</li>
                        </ol>
                      </Alert>
                    )}
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                    <Button
                      variant="contained"
                      size="small"
                      onClick={() => saveGmailMutation.mutate(appPassword.trim() || undefined)}
                      disabled={
                        saveGmailMutation.isPending ||
                        !!gmailEmailError ||
                        !formData.gmailSenderEmail?.trim() ||
                        (!appPassword.trim() && !formData.gmailAppPasswordSet)
                      }
                      startIcon={saveGmailMutation.isPending ? <CircularProgress size={16} /> : undefined}
                      sx={{ textTransform: 'none' }}
                    >
                      {t('notifications.saveGmailSettings')}
                    </Button>
                    {isGmailConnected && (
                      <Button
                        variant="text"
                        color="error"
                        size="small"
                        onClick={() => disconnectGmailMutation.mutate()}
                        disabled={disconnectGmailMutation.isPending}
                        sx={{ textTransform: 'none' }}
                      >
                        {t('notifications.disconnectGmail')}
                      </Button>
                    )}
                  </Box>

                  {saveGmailMutation.isSuccess && (
                    <Alert severity="success">{t('notifications.gmailSaveSuccess')}</Alert>
                  )}
                  {saveGmailMutation.isError && (
                    <Alert severity="error">
                      {(saveGmailMutation.error as any)?.response?.data?.message ||
                        t('notifications.gmailSaveError')}
                    </Alert>
                  )}
                </Stack>
              </Box>

              <Divider />

              {/* Test email */}
              <Box>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => testEmailMutation.mutate()}
                  disabled={testEmailMutation.isPending || !isGmailConnected}
                  startIcon={
                    testEmailMutation.isPending ? (
                      <CircularProgress size={16} />
                    ) : (
                      <Send />
                    )
                  }
                  sx={{ textTransform: 'none' }}
                >
                  {t('notifications.sendTestEmail')}
                </Button>
                {!isGmailConnected && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                    {t('notifications.testEmailRequiresGmail')}
                  </Typography>
                )}
                {testEmailMutation.isSuccess && (
                  <Alert severity="success" sx={{ mt: 1 }}>
                    {t('notifications.testEmailSuccess')}
                  </Alert>
                )}
                {testEmailMutation.isError && (
                  <Alert severity="error" sx={{ mt: 1 }}>
                    {(testEmailMutation.error as any)?.response?.data?.message ||
                      t('notifications.testEmailError')}
                  </Alert>
                )}
              </Box>
            </Stack>
          )}
        </Box>
      </AnimatedCard>

      {/* WhatsApp Disconnect Notifications - DISABLED */}
      {/*
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Notifications sx={{ mr: 1.5, color: 'accent.main' }} />
            <Typography variant="h6">{t('notifications.whatsappMonitoring')}</Typography>
          </Box>

          <FormControlLabel
            control={
              <Checkbox
                checked={formData.notifyOnWhatsappDisconnect ?? true}
                onChange={(e) => onFormChange({ notifyOnWhatsappDisconnect: e.target.checked })}
              />
            }
            label={t('notifications.notifyOnDisconnect')}
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 4 }}>
            {t('notifications.notifyOnDisconnectHelp')}
          </Typography>
        </Box>
      </AnimatedCard>
      */}
    </Stack>
  );
}
