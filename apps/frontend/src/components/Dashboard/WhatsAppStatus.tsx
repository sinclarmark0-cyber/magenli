import { useState, useEffect, useRef } from 'react';
import {
  Typography,
  Box,
  Button,
  CircularProgress,
} from '@mui/material';
import { CheckCircle, Warning, WhatsApp as WhatsAppIcon } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { whatsappApi, WhatsAppStatus as WhatsAppStatusType } from '../../services/api';
import { Link } from '@tanstack/react-router';
import { useAccountStore } from '../../store/accountStore';
import { useTranslation } from 'react-i18next';
import { designTokens } from '../../theme';

export function WhatsAppStatus() {
  const { t } = useTranslation('whatsapp');
  const { selectedAccountId } = useAccountStore();
  const [initializing, setInitializing] = useState(false);
  const initAttemptedRef = useRef<string | null>(null);

  const {
    data: status,
    isLoading,
    error,
    isFetching,
  } = useQuery<WhatsAppStatusType>({
    queryKey: ['whatsapp-status', selectedAccountId],
    queryFn: () => whatsappApi.getStatus(selectedAccountId!),
    refetchInterval: 30000, // Refresh every 30 seconds (reduced from 10s)
    enabled: !!selectedAccountId,
    staleTime: 15000, // Consider data fresh for 15 seconds (reduced from 5s)
    placeholderData: (previousData) => previousData, // Keep previous data while fetching
  });

  // Auto-initialize WhatsApp client if it doesn't exist
  useEffect(() => {
    const initializeIfNeeded = async () => {
      if (
        selectedAccountId &&
        status &&
        !status.clientExists &&
        !status.ready &&
        !initializing &&
        initAttemptedRef.current !== selectedAccountId
      ) {
        initAttemptedRef.current = selectedAccountId;
        setInitializing(true);
        try {
          await whatsappApi.initialize(selectedAccountId);
        } catch (err) {
          console.error('Auto-initialize WhatsApp failed:', err);
        } finally {
          setInitializing(false);
        }
      }
    };

    initializeIfNeeded();
  }, [selectedAccountId, status, initializing]);

  // Reset init attempt when account changes
  useEffect(() => {
    if (selectedAccountId && initAttemptedRef.current !== selectedAccountId) {
      initAttemptedRef.current = null;
    }
  }, [selectedAccountId]);

  // Compact inline status badge for hero section
  const getStatusBadge = () => {
    // Show message if no account selected
    if (!selectedAccountId) {
      return (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            px: 2,
            py: 1,
            borderRadius: `${designTokens.borderRadius.small}px`,
            bgcolor: 'action.hover',
          }}
        >
          <Warning sx={{ fontSize: '1.25rem', color: 'text.secondary' }} />
          <Typography
            variant="body2"
            sx={{
              fontWeight: 600,
              color: "text.primary"
            }}>
            {t('statusCard.noAccountSelected')}
          </Typography>
        </Box>
      );
    }

    // Only show loading spinner on initial load (no cached data yet)
    if (isLoading && !status) {
      return (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            px: 2,
            py: 1,
            borderRadius: `${designTokens.borderRadius.small}px`,
            bgcolor: 'action.hover',
          }}
        >
          <CircularProgress size={16} />
          <Typography
            variant="body2"
            sx={{
              fontWeight: 600,
              color: "text.primary"
            }}>
            {t('statusCard.checkingStatus')}
          </Typography>
        </Box>
      );
    }

    // Only show error if there's an actual error AND no cached status data
    if (error && !status) {
      return (
        <Button
          component={Link}
          to="/whatsapp-setup"
          variant="contained"
          size="small"
          sx={{
            borderRadius: `${designTokens.borderRadius.small}px`,
            fontWeight: 600,
            textTransform: 'none',
          }}
          startIcon={<Warning />}
        >
          {t('statusCard.setupButton')}
        </Button>
      );
    }

    // Show initializing state when connection is being established
    const isInitializing = initializing || (status?.clientExists && !status?.ready);

    if (isInitializing) {
      return (
        <Button
          component={Link}
          to="/whatsapp-setup"
          variant="contained"
          size="small"
          sx={{
            borderRadius: `${designTokens.borderRadius.small}px`,
            fontWeight: 600,
            textTransform: 'none',
          }}
          startIcon={<CircularProgress size={16} color="inherit" />}
        >
          {t('statusCard.initializing')}
        </Button>
      );
    }

    if (status?.ready) {
      return (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            px: 2,
            py: 1.25,
            minHeight: 56,
            borderRadius: `${designTokens.borderRadius.small}px`,
            bgcolor: 'success.50',
            border: '1px solid',
            borderColor: 'success.light',
          }}
        >
          <CheckCircle
            sx={{
              fontSize: '1.5rem',
              color: 'success.main',
              flexShrink: 0,
            }}
          />
          <Box sx={{ textAlign: 'start' }}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 600,
                color: "success.dark",
                lineHeight: 1.3
              }}>
              {t('statusCard.connected')}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                fontSize: '0.75rem',
                lineHeight: 1.3
              }}>
              {t('statusCard.monitoringRealtime')}
            </Typography>
          </Box>
        </Box>
      );
    }

    return (
      <Button
        component={Link}
        to="/whatsapp-setup"
        variant="contained"
        size="small"
        sx={{
          borderRadius: `${designTokens.borderRadius.small}px`,
          fontWeight: 600,
          textTransform: 'none',
        }}
        startIcon={<WhatsAppIcon />}
      >
        {status?.hasQrCode ? t('statusCard.scanQrButton') : t('statusCard.setupButton')}
      </Button>
    );
  };

  return getStatusBadge();
}
