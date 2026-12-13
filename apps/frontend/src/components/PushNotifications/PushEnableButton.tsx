/**
 * Compact push notifications toggle for tight spaces (e.g. dashboard hero row).
 * Shows current permission state via icon/color and toggles enable/disable on tap.
 */
import { useState } from 'react';
import {
  Box,
  Button,
  Tooltip,
  CircularProgress,
  Typography,
} from '@mui/material';
import {
  Notifications as NotificationsIcon,
  NotificationsActive as EnabledIcon,
  NotificationsOff as DisabledIcon,
  NotificationsPaused as BlockedIcon,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { alpha } from '@mui/material/styles';
import { useNotifications } from '../../hooks/useNotifications';
import { designTokens } from '../../theme';

export function PushEnableButton() {
  const { t } = useTranslation('settings');
  const [loading, setLoading] = useState(false);

  const {
    pushEnabled,
    pushPermission,
    isPushSupported,
    enablePush,
    disablePush,
  } = useNotifications();

  const handleToggle = async () => {
    if (!isPushSupported || pushPermission === 'denied' || loading) {
      return;
    }

    setLoading(true);
    try {
      if (pushEnabled) {
        await disablePush();
      } else {
        await enablePush();
      }
    } finally {
      setLoading(false);
    }
  };

  const getState = () => {
    if (!isPushSupported) return 'notSupported';
    if (pushPermission === 'denied') return 'blocked';
    if (pushEnabled) return 'enabled';
    return 'disabled';
  };

  if (!isPushSupported) {
    return null;
  }

  const state = getState();

  const config = {
    notSupported: {
      icon: <NotificationsIcon />,
      color: 'inherit' as const,
      variant: 'outlined' as const,
      label: t('notifications.pushStatus.notSupported'),
      subtitle: '',
      tooltip: t('notifications.pushStatus.notSupported'),
    },
    enabled: {
      icon: <EnabledIcon />,
      color: 'success' as const,
      variant: 'outlined' as const,
      label: t('notifications.pushButton.enabled'),
      subtitle: t('notifications.pushButton.subtitle.enabled'),
      tooltip: t('notifications.disablePush'),
    },
    disabled: {
      icon: <DisabledIcon />,
      color: 'warning' as const,
      variant: 'outlined' as const,
      label: t('notifications.pushButton.disabled'),
      subtitle: t('notifications.pushButton.subtitle.disabled'),
      tooltip: t('notifications.enablePush'),
    },
    blocked: {
      icon: <BlockedIcon />,
      color: 'error' as const,
      variant: 'outlined' as const,
      label: t('notifications.pushButton.blocked'),
      subtitle: t('notifications.pushButton.subtitle.blocked'),
      tooltip: t('notifications.pushStatus.blocked'),
    },
  }[state];

  const disabled = !isPushSupported || pushPermission === 'denied' || loading;

  return (
    <Tooltip title={config.tooltip} arrow>
      <Box sx={{ display: 'flex', alignItems: 'stretch' }}>
        <Button
          onClick={handleToggle}
          disabled={disabled}
          color={config.color}
          variant={config.variant}
          aria-label={config.tooltip}
          sx={{
            minHeight: 56,
            width: '100%',
            px: 2,
            py: 1.25,
            borderRadius: `${designTokens.borderRadius.small}px`,
            fontWeight: 600,
            textTransform: 'none',
            justifyContent: 'flex-start',
            borderWidth: '1px',
            ...(state === 'disabled' && {
              bgcolor: (theme) => alpha(theme.palette.warning.main, 0.08),
              '&:hover': {
                bgcolor: (theme) => alpha(theme.palette.warning.main, 0.12),
              },
            }),
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, width: '100%' }}>
            {loading ? (
              <CircularProgress size={20} color="inherit" sx={{ flexShrink: 0 }} />
            ) : (
              <Box sx={{ display: 'flex', flexShrink: 0 }}>{config.icon}</Box>
            )}
            <Box sx={{ textAlign: 'start' }}>
              <Typography
                component="span"
                variant="body2"
                sx={{
                  fontWeight: 600,
                  display: 'block',
                  lineHeight: 1.3
                }}>
                {loading ? t('notifications.processing') : config.label}
              </Typography>
              {!loading && config.subtitle && (
                <Typography component="span" variant="caption" sx={{ display: 'block', fontSize: '0.75rem', lineHeight: 1.3, opacity: 0.85 }}>
                  {config.subtitle}
                </Typography>
              )}
            </Box>
          </Box>
        </Button>
      </Box>
    </Tooltip>
  );
}
