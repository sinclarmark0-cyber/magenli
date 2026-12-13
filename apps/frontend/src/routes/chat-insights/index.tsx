import { Navigate, Link } from '@tanstack/react-router';
import { Container, Typography, Box, CircularProgress, Alert, Button } from '@mui/material';
import SettingsIcon from '@mui/icons-material/Settings';
import InsightsIcon from '@mui/icons-material/Insights';
import LockIcon from '@mui/icons-material/Lock';
import { useQuery } from '@tanstack/react-query';
import { createRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { rootRoute } from '../__root';
import { chatInsightsApi, configApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { useAccountStore } from '../../store/accountStore';
import { ChatInsightsList } from '../../components/ChatInsights/ChatInsightsList';
import { designTokens } from '../../theme';

export const chatInsightsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chat-insights',
  component: ChatInsightsPage,
});

function ChatInsightsPage() {
  const { t } = useTranslation('chatInsights');
  const { isAuthenticated } = useAuthStore();
  const { selectedAccountId } = useAccountStore();

  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  const { data: config, isLoading: isConfigLoading } = useQuery({
    queryKey: ['config', selectedAccountId],
    queryFn: () => configApi.getConfig(),
    enabled: !!selectedAccountId,
  });

  const isEnabled = config?.enableChatInsights ?? false;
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
    queryKey: ['chatInsights', selectedAccountId],
    queryFn: () => chatInsightsApi.getChatInsights(selectedAccountId),
    enabled: !!selectedAccountId && isEnabled,
    placeholderData: (previousData) => previousData,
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

        {!isEnabled && (
          <Alert
            severity="warning"
            sx={{ mb: 3 }}
            action={
              <Button
                component={Link}
                to="/settings?tab=chat-insights"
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
            <Typography variant="body2">
              {t('disabled.message')}
            </Typography>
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
                    background: designTokens.colors.primary.gradient,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: 0.15,
                    position: 'relative',
                  }}
                >
                  <InsightsIcon
                    sx={{
                      fontSize: 56,
                      color: designTokens.colors.primary.dark,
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
                {t('noInsights')}
              </Typography>
              <Typography
                variant="body1"
                align="center"
                sx={{
                  color: "text.secondary",
                  maxWidth: 400
                }}>
                {t('noInsightsDescription')}
              </Typography>
              <Typography
                variant="body2"
                align="center"
                sx={{
                  color: "text.secondary",
                  opacity: 0.7
                }}>
                {t('noInsightsHint')}
              </Typography>
            </Box>
          </motion.div>
        ) : isEnabled ? (
          <ChatInsightsList insights={data!} />
        ) : null}
      </Box>
    </Container>
  );
}
