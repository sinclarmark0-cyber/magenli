import { Navigate, Link } from '@tanstack/react-router';
import { Container, Typography, Box, CircularProgress, Alert, Button } from '@mui/material';
import { Settings as SettingsIcon, Security as SecurityIcon, Lock as LockIcon } from '@mui/icons-material';
import { useQuery, useMutation } from '@tanstack/react-query';
import { createRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { useState } from 'react';
import { rootRoute } from '../__root';
import { behavioralAlertsApi, configApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { useAccountStore } from '../../store/accountStore';
import { AlertsList } from '../../components/BehavioralAlerts';
import { designTokens } from '../../theme';

export const behavioralAlertsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/behavioral-alerts',
  component: BehavioralAlertsPage,
});

function BehavioralAlertsPage() {
  const { t } = useTranslation('behavioralAlerts');
  const { isAuthenticated } = useAuthStore();
  const { selectedAccountId } = useAccountStore();
  const [triggerSuccess, setTriggerSuccess] = useState(false);

  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  const { data: config, isLoading: isConfigLoading } = useQuery({
    queryKey: ['config', selectedAccountId],
    queryFn: () => configApi.getConfig(),
    enabled: !!selectedAccountId,
  });

  const isEnabled = config?.enableBehavioralAlerts ?? false;
  const isPrivacyMode = config?.privacyMode ?? false;

  // Redirect to privacy monitor if privacy mode is enabled
  if (isPrivacyMode) {
    return (
      <Container maxWidth="lg">
        <Box
          sx={{
            py: 8,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
          }}
        >
          <LockIcon sx={{ fontSize: 64, color: 'text.disabled' }} />
          <Typography variant="h5" sx={{
            color: "text.primary"
          }}>
            {t('privacyMode.title')}
          </Typography>
          <Typography variant="body1" sx={{
            color: "text.secondary"
          }}>
            {t('privacyMode.message')}
          </Typography>
        </Box>
      </Container>
    );
  }

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['behavioralAlerts', selectedAccountId],
    queryFn: () => behavioralAlertsApi.getAlerts(),
    enabled: !!selectedAccountId && isEnabled,
    placeholderData: (previousData) => previousData,
  });

  const triggerAnalysisMutation = useMutation({
    mutationFn: () => behavioralAlertsApi.triggerAnalysis(),
    onSuccess: () => {
      setTriggerSuccess(true);
      setTimeout(() => setTriggerSuccess(false), 3000);
      // Refetch after a delay to allow analysis to complete
      setTimeout(() => refetch(), 5000);
    },
  });

  if (isLoading || isConfigLoading) {
    return (
      <Container maxWidth="lg">
        <Box
          sx={{
            py: 4,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '50vh',
          }}
        >
          <CircularProgress />
        </Box>
      </Container>
    );
  }

  if (error) {
    return (
      <Container maxWidth="lg">
        <Box sx={{ py: 4 }}>
          <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => refetch()}>Retry</Button>}>
            {t('loadError')}
          </Alert>
        </Box>
      </Container>
    );
  }

  return (
    <Container maxWidth="lg">
      <Box sx={{ py: 4 }}>
        <Box sx={{ mb: 4 }}>
          <Typography variant="h4" component="h1" gutterBottom>
            {t('title')}
          </Typography>
          <Typography variant="body1" sx={{
            color: "text.secondary"
          }}>
            {t('subtitle')}
          </Typography>
        </Box>

        {/* Trigger Analysis Success Message */}
        {triggerSuccess && (
          <Alert severity="success" sx={{ mb: 3 }}>
            {t('triggerSuccess')}
          </Alert>
        )}

        {!isEnabled && (
          <Alert
            severity="warning"
            sx={{ mb: 3 }}
            action={
              <Button
                component={Link}
                to="/settings?tab=behavioral-alerts"
                color="inherit"
                size="small"
                startIcon={<SettingsIcon />}
              >
                {t('disabled.enableButton')}
              </Button>
            }
          >
            <Typography variant="subtitle2" sx={{
              fontWeight: 600
            }}>
              {t('disabled.title')}
            </Typography>
            <Typography variant="body2">{t('disabled.message')}</Typography>
          </Alert>
        )}

        {isEnabled && (!data || data.length === 0) ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <Box
              sx={{
                py: 10,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2.5,
              }}
            >
              <motion.div
                initial={{ scale: 0.8 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.5, delay: 0.2 }}
              >
                <Box
                  sx={{
                    width: 120,
                    height: 120,
                    borderRadius: '50%',
                    background: `linear-gradient(135deg, ${designTokens.colors.error.main}20 0%, ${designTokens.colors.warning.main}20 100%)`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: 0.8,
                    position: 'relative',
                  }}
                >
                  <SecurityIcon
                    sx={{
                      fontSize: 56,
                      color: designTokens.colors.error.main,
                      opacity: 0.8,
                    }}
                  />
                </Box>
              </motion.div>
              <Typography
                variant="h6"
                align="center"
                sx={{
                  color: "text.primary",
                  fontWeight: 600
                }}>
                {t('noAlerts')}
              </Typography>
              <Typography
                variant="body1"
                align="center"
                sx={{
                  color: "text.secondary",
                  maxWidth: 400
                }}>
                {t('noAlertsDescription')}
              </Typography>
              <Typography
                variant="body2"
                align="center"
                sx={{
                  color: "text.secondary",
                  opacity: 0.7
                }}>
                {t('noAlertsHint')}
              </Typography>
              <Button
                variant="contained"
                onClick={() => triggerAnalysisMutation.mutate()}
                disabled={triggerAnalysisMutation.isPending}
                sx={{ mt: 2 }}
              >
                {triggerAnalysisMutation.isPending
                  ? t('triggering')
                  : t('triggerAnalysis')}
              </Button>
            </Box>
          </motion.div>
        ) : isEnabled ? (
          <>
            <Box sx={{ mb: 3, display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                variant="outlined"
                onClick={() => triggerAnalysisMutation.mutate()}
                disabled={triggerAnalysisMutation.isPending}
              >
                {triggerAnalysisMutation.isPending
                  ? t('triggering')
                  : t('triggerAnalysis')}
              </Button>
            </Box>
            <AlertsList alerts={data!} accountId={selectedAccountId} />
          </>
        ) : null}
      </Box>
    </Container>
  );
}
