import { createRoute, Navigate } from '@tanstack/react-router';
import {
  Container,
  Typography,
  Box,
  Grid,
  CircularProgress,
  Alert,
  Paper,
  Button,
  ButtonGroup,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { rootRoute } from './__root';
import { detectionsApi } from '../services/api';
import { CategoryChart } from '../components/Analytics/CategoryChart';
import { useAuthStore } from '../store/authStore';
import { useAccountStore } from '../store/accountStore';
import { designTokens } from '../theme';
import { useState } from 'react';

export const analyticsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/analytics',
  component: AnalyticsPage,
});

// Circular progress metric card component
interface MetricCardProps {
  label: string;
  value: number;
  max?: number;
  gradient: string;
  delay?: number;
}

function CircularMetricCard({ label, value, max = 100, gradient, delay = 0 }: MetricCardProps) {
  const percentage = max > 0 ? Math.min((value / max) * 100, 100) : 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
    >
      <Paper
        sx={{
          p: 3,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          position: 'relative',
          overflow: 'hidden',
          '&::before': {
            content: '""',
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '4px',
            background: gradient,
          },
        }}
      >
        <Box sx={{ position: 'relative', display: 'inline-flex', mb: 2 }}>
          {/* Background circle */}
          <CircularProgress
            variant="determinate"
            value={100}
            size={100}
            thickness={4}
            sx={{
              color: 'rgba(0, 0, 0, 0.05)',
              position: 'absolute',
            }}
          />
          {/* Gradient progress circle */}
          <svg width={0} height={0}>
            <defs>
              <linearGradient id={`gradient-${label}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={gradient.match(/#[0-9A-Fa-f]{6}/g)?.[0] || '#10B981'} />
                <stop offset="100%" stopColor={gradient.match(/#[0-9A-Fa-f]{6}/g)?.[1] || '#34D399'} />
              </linearGradient>
            </defs>
          </svg>
          <CircularProgress
            variant="determinate"
            value={percentage}
            size={100}
            thickness={4}
            sx={{
              color: `url(#gradient-${label})`,
              '& .MuiCircularProgress-circle': {
                strokeLinecap: 'round',
              },
            }}
          />
          <Box
            sx={{
              top: 0,
              left: 0,
              bottom: 0,
              right: 0,
              position: 'absolute',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Typography
              variant="h4"
              component="div"
              sx={{
                fontWeight: 700,
                background: gradient,
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text',
              }}
            >
              {value}
            </Typography>
          </Box>
        </Box>
        <Typography
          variant="body2"
          sx={{
            color: "text.secondary",
            textAlign: "center"
          }}>
          {label}
        </Typography>
      </Paper>
    </motion.div>
  );
}

// Date range type
type DateRange = '7d' | '30d' | '90d';

function AnalyticsPage() {
  const { t } = useTranslation('analytics');
  const { isAuthenticated } = useAuthStore();
  const { selectedAccountId } = useAccountStore();
  const [dateRange, setDateRange] = useState<DateRange>('30d');

  // Redirect before doing anything else if not authenticated
  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  const { data: analytics, isLoading, error, refetch } = useQuery({
    queryKey: ['analytics', selectedAccountId, dateRange],
    queryFn: detectionsApi.getAnalytics,
    refetchInterval: 120000, // Refetch every 2 minutes (reduced from 1min)
    staleTime: 60000, // Consider data fresh for 1 minute
    enabled: !!selectedAccountId,
  });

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

  if (!analytics) {
    return null;
  }

  return (
    <Container maxWidth="lg">
      <Box sx={{ py: 4 }}>
        {/* Header with date range picker */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 4, flexWrap: 'wrap', gap: 2 }}>
          <Box>
            <Typography variant="h4" component="h1" gutterBottom>
              {t('title')}
            </Typography>
            <Typography variant="body1" sx={{
              color: "text.secondary"
            }}>
              {t('subtitle')}
            </Typography>
          </Box>

          {/* Date range selector */}
          <ButtonGroup variant="outlined" sx={{ flexShrink: 0 }}>
            {(['7d', '30d', '90d'] as DateRange[]).map((range) => (
              <Button
                key={range}
                onClick={() => setDateRange(range)}
                variant={dateRange === range ? 'contained' : 'outlined'}
                sx={{
                  minWidth: 100,
                  background: dateRange === range ? designTokens.colors.primary.gradient : 'transparent',
                  '&:hover': {
                    background: dateRange === range ? designTokens.colors.primary.gradient : 'rgba(16, 185, 129, 0.08)',
                    filter: dateRange === range ? 'brightness(1.05)' : 'none',
                  },
                }}
              >
                {t(`dateRange.${range}`)}
              </Button>
            ))}
          </ButtonGroup>
        </Box>

        {/* Key Metrics with Circular Progress */}
        <Grid container spacing={3} sx={{ mb: 4 }}>
          <Grid
            size={{
              xs: 12,
              sm: 6,
              md: 3
            }}>
            <CircularMetricCard
              label={t('metrics.avgConfidence')}
              value={analytics.averageConfidence}
              max={100}
              gradient={designTokens.colors.primary.gradient}
              delay={0}
            />
          </Grid>
          <Grid
            size={{
              xs: 12,
              sm: 6,
              md: 3
            }}>
            <CircularMetricCard
              label={t('metrics.activeCategories')}
              value={analytics.detectionsByCategory.length}
              max={5}
              gradient={designTokens.colors.secondary.gradient}
              delay={0.1}
            />
          </Grid>
          <Grid
            size={{
              xs: 12,
              sm: 6,
              md: 3
            }}>
            <CircularMetricCard
              label={t('metrics.daysTracked')}
              value={analytics.daysTracked || 0}
              max={30}
              gradient={designTokens.colors.accent.gradient}
              delay={0.2}
            />
          </Grid>
        </Grid>

        {/* Charts */}
        <Grid container spacing={3}>
          <Grid size={12}>
            <CategoryChart data={analytics.detectionsByCategory} />
          </Grid>
        </Grid>
      </Box>
    </Container>
  );
}

