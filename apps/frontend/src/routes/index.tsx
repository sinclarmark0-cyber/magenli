import { useEffect } from 'react';
import { createRoute, Navigate, Link } from '@tanstack/react-router';
import { Container, Typography, Box, Grid, CircularProgress, Alert, AlertTitle, Button } from '@mui/material';
import {
  MessageOutlined,
  WarningAmberOutlined,
} from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { rootRoute } from './__root';
import { statisticsApi, configApi, whatsappApi } from '../services/api';
import { StatisticsCard } from '../components/Dashboard/StatisticsCard';
import { ActiveChats } from '../components/Dashboard/ActiveChats';
import { SubscribedChannels } from '../components/Dashboard/SubscribedChannels';
import { WhatsAppStatus } from '../components/Dashboard/WhatsAppStatus';
import { PendingAnalysisAlert } from '../components/Dashboard/PendingAnalysisAlert';
import { UserInsights } from '../components/Dashboard/UserInsights';
import { AlertsSummaryCard } from '../components/BehavioralAlerts';
import { PushEnableButton } from '../components/PushNotifications/PushEnableButton';
import { useAuthStore } from '../store/authStore';
import { useAccountStore } from '../store/accountStore';
import { designTokens } from '../theme';

export const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: DashboardPage,
});

function DashboardPage() {
  const { t } = useTranslation(['dashboard', 'common']);
  const { isAuthenticated, user } = useAuthStore();
  const { selectedAccountId, setAccounts } = useAccountStore();

  // All hooks must be called unconditionally at the top.
  // Use the status endpoint so the store gets the same rich account objects
  // (isConnected, hasQrCode, profilePictureUrl) that AccountSelector uses.
  // Without this, the dashboard overwrites the store with stripped-down
  // accounts and the dropdown avatar disappears after navigation.
  const { data: fetchedAccounts, isLoading: isAccountsLoading, isFetching: isAccountsFetching } = useQuery({
    queryKey: ['accounts', 'status'],
    queryFn: whatsappApi.getAccountsWithStatus,
    staleTime: 60000,
  });

  const { data: config } = useQuery({
    queryKey: ['config', selectedAccountId],
    queryFn: configApi.getConfig,
    enabled: !!selectedAccountId,
  });

  const { data: statistics, isLoading, error, refetch } = useQuery({
    queryKey: ['statistics', selectedAccountId],
    queryFn: statisticsApi.getStatistics,
    refetchInterval: 60000, // Refresh every 60 seconds (reduced from 30s)
    staleTime: 30000, // Consider data fresh for 30 seconds
    enabled: !!selectedAccountId,
  });

  // Update store when accounts are fetched
  useEffect(() => {
    if (fetchedAccounts) {
      setAccounts(fetchedAccounts);
    }
  }, [fetchedAccounts, setAccounts]);

  const isPrivacyMode = config?.privacyMode ?? false;

  // Now handle conditional renders after all hooks
  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  // Wait for accounts to be loaded before deciding on redirect. A cached
  // empty list with a refetch in flight is not a confirmed "no accounts" —
  // don't redirect until the fetch settles.
  if (isAccountsLoading || (fetchedAccounts?.length === 0 && isAccountsFetching)) {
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

  // Only redirect to add account after we've confirmed there are no accounts
  // Use explicit check to prevent premature redirects during cache updates
  const shouldRedirectToCreateAccount = 
    fetchedAccounts !== undefined && 
    fetchedAccounts.length === 0;

  if (shouldRedirectToCreateAccount) {
    return <Navigate to="/accounts/add" />;
  }

  // Show message if no account is selected (shouldn't happen if accounts exist)
  if (!selectedAccountId) {
    return (
      <Container maxWidth="lg">
        <Box sx={{ py: 4 }}>
          <Alert severity="info">
            <AlertTitle>{t('noAccountSelected')}</AlertTitle>
            {t('noAccountSelectedDescription')}
          </Alert>
        </Box>
      </Container>
    );
  }

  if (isLoading) {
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

  if (!statistics) {
    return null;
  }

  // Get greeting based on time of day
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('common:greeting.morning');
    if (hour < 18) return t('common:greeting.afternoon');
    return t('common:greeting.evening');
  };

  return (
    <Container maxWidth="lg">
      <Box sx={{ py: { xs: 2, sm: 3, md: 4 } }}>
        {/* Unified Hero Section with WhatsApp Status */}
        <Box
          sx={{
            backgroundColor: 'success.50',
            borderRadius: `${designTokens.borderRadius.large}px`,
            p: { xs: 2.5, sm: 3 },
            mb: 4,
            position: 'relative',
            overflow: 'hidden',
            border: '1px solid',
            borderColor: 'divider',
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: { xs: 'stretch', sm: 'center' },
              justifyContent: 'space-between',
              flexDirection: { xs: 'column', sm: 'row' },
              gap: 2,
            }}
          >
            <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
              <Typography
                variant="h3"
                component="h1"
                sx={{
                  mb: 0.5,
                  color: 'text.primary',
                }}
              >
                {getGreeting()}, {user?.username || t('common:greeting.fallback')}!
              </Typography>
            </Box>

            <Box
              sx={{
                display: 'flex',
                flexDirection: { xs: 'column', sm: 'row' },
                alignItems: 'stretch',
                gap: 1.5,
                width: { xs: '100%', sm: 'auto' },
              }}
            >
              {/* Push Notifications toggle */}
              <PushEnableButton />

              {/* WhatsApp Status Inline */}
              <WhatsAppStatus />
            </Box>
          </Box>
        </Box>

        {/* Behavioral Alerts Summary — answers "Is my child okay?" */}
        {!isPrivacyMode && (
          <Box sx={{ mb: 4 }}>
            <AlertsSummaryCard accountId={selectedAccountId} />
          </Box>
        )}

        {/* Pending Analysis Alert */}
        <PendingAnalysisAlert />

        {/* Privacy Mode Info Banner */}
        {isPrivacyMode && (
          <Alert
            severity="info"
            sx={{
              mb: 4,
              borderRadius: `${designTokens.borderRadius.medium}px`,
            }}
          >
            <AlertTitle sx={{ fontWeight: 600 }}>{t('privacyBanner.title')}</AlertTitle>
            {t('privacyBanner.description')}{' '}
            <Link to="/privacy-monitor" style={{ color: 'inherit', fontWeight: 'bold' }}>
              {t('privacyBanner.viewMonitor')}
            </Link>
          </Alert>
        )}

        {/* User Insights — "How is my child doing?" */}
        <Box sx={{ mb: 4 }}>
          <UserInsights />
        </Box>

        {/* Statistics — key numbers only */}
        <Box sx={{ mb: 4 }}>
          <Grid container spacing={3}>
            {isPrivacyMode ? (
              <>
                <Grid
                  size={{
                    xs: 12,
                    sm: 6
                  }}>
                  <StatisticsCard
                    title={t('stats.harmfulDetected')}
                    value={statistics.totalDetections}
                    icon={<WarningAmberOutlined fontSize="large" />}
                    color="error.main"
                  />
                </Grid>
                <Grid
                  size={{
                    xs: 12,
                    sm: 6
                  }}>
                  <StatisticsCard
                    title={t('stats.thisWeek')}
                    value={
                      statistics.recentDetections.filter((d) => {
                        const weekAgo = new Date();
                        weekAgo.setDate(weekAgo.getDate() - 7);
                        return new Date(d.createdAt) >= weekAgo;
                      }).length
                    }
                    icon={<MessageOutlined fontSize="large" />}
                    color="warning.main"
                  />
                </Grid>
              </>
            ) : (
              <>
                <Grid
                  size={{
                    xs: 12,
                    sm: 6
                  }}>
                  <StatisticsCard
                    title={t('stats.totalMessages')}
                    value={statistics.totalMessages}
                    icon={<MessageOutlined fontSize="large" />}
                    color="primary.main"
                  />
                </Grid>
                <Grid
                  size={{
                    xs: 12,
                    sm: 6
                  }}>
                  <StatisticsCard
                    title={t('stats.detections')}
                    value={statistics.totalDetections}
                    icon={<WarningAmberOutlined fontSize="large" />}
                    color="error.main"
                    subtitle={t('stats.ofAnalyzed', { percentage: Math.round((statistics.totalDetections / statistics.analyzedMessages) * 100) || 0 })}
                  />
                </Grid>
              </>
            )}
          </Grid>
        </Box>

        {/* Active Chats */}
        <Box sx={{ mb: 4 }}>
          <ActiveChats />
        </Box>

        {/* Subscribed Channels */}
        <Box sx={{ mb: 4 }}>
          <SubscribedChannels />
        </Box>
      </Box>
    </Container>
  );
}
