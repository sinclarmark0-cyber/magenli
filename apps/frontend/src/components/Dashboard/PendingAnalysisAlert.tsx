/**
 * Dashboard alert that shows when there are stale messages pending analysis.
 * Provides a quick action to re-trigger analysis without navigating to settings.
 */
import { useState, useEffect, useCallback } from 'react';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  CircularProgress,
  Collapse,
  Typography,
} from '@mui/material';
import { PlayArrow, Refresh, Close } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { messagesApi } from '../../services/api';

export function PendingAnalysisAlert() {
  const { t } = useTranslation('dashboard');

  const [stalePendingCount, setStalePendingCount] = useState<number>(0);
  const [isLoadingPending, setIsLoadingPending] = useState(true);
  const [isRetriggering, setIsRetriggering] = useState(false);
  const [retriggerSuccess, setRetriggerSuccess] = useState<{ queued: number } | null>(null);
  const [retriggerError, setRetriggerError] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const fetchStalePending = useCallback(async () => {
    try {
      setIsLoadingPending(true);
      const result = await messagesApi.getStalePendingAnalysis(5);
      setStalePendingCount(result.count);
    } catch (error) {
      console.error('Failed to fetch stale pending count:', error);
    } finally {
      setIsLoadingPending(false);
    }
  }, []);

  useEffect(() => {
    fetchStalePending();
  }, [fetchStalePending]);

  const handleRetriggerAnalysis = async () => {
    try {
      setIsRetriggering(true);
      setRetriggerError(false);
      setRetriggerSuccess(null);
      const result = await messagesApi.retriggerStalePendingAnalysis(5);
      setRetriggerSuccess({ queued: result.queued });
      setStalePendingCount(0);
    } catch (error) {
      console.error('Failed to retrigger analysis:', error);
      setRetriggerError(true);
    } finally {
      setIsRetriggering(false);
    }
  };

  // Don't show if dismissed, loading, or no stale pending messages
  if (dismissed || isLoadingPending || (stalePendingCount === 0 && !retriggerSuccess)) {
    return null;
  }

  // Show success message briefly after retrigger
  if (retriggerSuccess) {
    return (
      <Alert
        severity="success"
        sx={{ mb: 3 }}
        onClose={() => setRetriggerSuccess(null)}
      >
        {t('pendingAnalysis.retriggerSuccess', { count: retriggerSuccess.queued })}
      </Alert>
    );
  }

  return (
    <Collapse in={stalePendingCount > 0}>
      <Box>
        <Alert
          severity="warning"
          sx={{
            mb: 3,
            flexDirection: { xs: 'column', sm: 'row' },
            alignItems: { xs: 'flex-start', sm: 'center' },
            '& .MuiAlert-action': {
              width: { xs: '100%', sm: 'auto' },
              pl: { xs: 0, sm: 2 },
              pt: { xs: 1, sm: 0 },
              justifyContent: { xs: 'flex-end', sm: 'flex-start' },
            },
          }}
          action={
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                flexWrap: 'wrap',
                justifyContent: { xs: 'flex-end', sm: 'flex-start' },
              }}
            >
              <Button
                size="small"
                color="inherit"
                startIcon={isRetriggering ? <CircularProgress size={16} color="inherit" /> : <PlayArrow />}
                onClick={handleRetriggerAnalysis}
                disabled={isRetriggering}
                sx={{ fontWeight: 600 }}
              >
                {isRetriggering ? t('pendingAnalysis.retriggering') : t('pendingAnalysis.retriggerButton')}
              </Button>
              <Button
                size="small"
                color="inherit"
                onClick={fetchStalePending}
                sx={{ minWidth: 'auto', p: 0.5 }}
              >
                <Refresh fontSize="small" />
              </Button>
              <Button
                size="small"
                color="inherit"
                onClick={() => setDismissed(true)}
                sx={{ minWidth: 'auto', p: 0.5 }}
              >
                <Close fontSize="small" />
              </Button>
            </Box>
          }
        >
          <AlertTitle sx={{ fontWeight: 600 }}>{t('pendingAnalysis.title')}</AlertTitle>
          <Typography variant="body2">
            {t('pendingAnalysis.description', { count: stalePendingCount })}
          </Typography>
          {retriggerError && (
            <Typography variant="body2" color="error" sx={{ mt: 1 }}>
              {t('pendingAnalysis.retriggerError')}
            </Typography>
          )}
        </Alert>
      </Box>
    </Collapse>
  );
}
