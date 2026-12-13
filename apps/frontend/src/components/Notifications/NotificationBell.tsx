import { useState, useRef } from 'react';
import {
  IconButton,
  Badge,
  Popover,
  Box,
  Typography,
  List,
  ListItem,
  ListItemText,
  ListItemIcon,
  Divider,
  Button,
  Tooltip,
  Chip,
} from '@mui/material';
import {
  Notifications as NotificationsIcon,
  Warning as WarningIcon,
  Info as InfoIcon,
  CheckCircle as SuccessIcon,
  Error as ErrorIcon,
  DoneAll as MarkAllReadIcon,
  Delete as ClearIcon,
} from '@mui/icons-material';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { useNotifications } from '../../hooks/useNotifications';
import { designTokens } from '../../theme';
import type { Notification } from '../../store/notificationStore';

const getNotificationIcon = (type: Notification['type']) => {
  switch (type) {
    case 'detection':
    case 'warning':
      return <WarningIcon sx={{ color: 'warning.main' }} />;
    case 'success':
      return <SuccessIcon sx={{ color: 'success.main' }} />;
    case 'error':
      return <ErrorIcon sx={{ color: 'error.main' }} />;
    default:
      return <InfoIcon sx={{ color: 'info.main' }} />;
  }
};

const formatTimestamp = (date: Date): string => {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
};

export function NotificationBell() {
  const { t } = useTranslation('notifications');
  const navigate = useNavigate();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const {
    notifications,
    unreadCount,
    socketConnected,
    pushEnabled,
    markAsRead,
    markAllAsRead,
    clearNotifications,
  } = useNotifications();

  const handleOpen = () => setOpen(true);
  const handleClose = () => setOpen(false);

  const handleNotificationClick = (notification: Notification) => {
    markAsRead(notification.id);
    handleClose();

    // Navigate to detection if available
    if (notification.data?.url) {
      navigate({ to: notification.data.url });
    }
  };

  return (
    <>
      <Tooltip title={t('notifications', { defaultValue: 'Notifications' })}>
        <IconButton
          ref={anchorRef}
          onClick={handleOpen}
          sx={{
            color: 'text.primary',
            position: 'relative',
          }}
        >
          <Badge
            badgeContent={unreadCount}
            color="error"
            max={99}
            sx={{
              '& .MuiBadge-badge': {
                fontSize: '0.7rem',
                minWidth: 18,
                height: 18,
              },
            }}
          >
            <NotificationsIcon />
          </Badge>
          {/* Connection indicator dot */}
          <Box
            sx={{
              position: 'absolute',
              bottom: 6,
              right: 6,
              width: 8,
              height: 8,
              borderRadius: '50%',
              bgcolor: socketConnected ? 'success.main' : 'grey.400',
              border: '1.5px solid',
              borderColor: 'background.paper',
            }}
          />
        </IconButton>
      </Tooltip>

      <Popover
        open={open}
        anchorEl={anchorRef.current}
        onClose={handleClose}
        anchorOrigin={{
          vertical: 'bottom',
          horizontal: 'right',
        }}
        transformOrigin={{
          vertical: 'top',
          horizontal: 'right',
        }}
        slotProps={{
          paper: {
            sx: {
              width: 380,
              maxHeight: 480,
              borderRadius: `${designTokens.borderRadius.medium}px`,
              mt: 1,
            },
          },
        }}
      >
        {/* Header */}
        <Box
          sx={{
            p: 2,
            borderBottom: 1,
            borderColor: 'divider',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="h6">
              {t('notifications', { defaultValue: 'Notifications' })}
            </Typography>
            {unreadCount > 0 && (
              <Chip
                label={unreadCount}
                size="small"
                color="primary"
                sx={{ height: 20, fontSize: '0.7rem' }}
              />
            )}
          </Box>
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            {unreadCount > 0 && (
              <Tooltip title={t('markAllRead', { defaultValue: 'Mark all read' })}>
                <IconButton size="small" onClick={markAllAsRead}>
                  <MarkAllReadIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {notifications.length > 0 && (
              <Tooltip title={t('clearAll', { defaultValue: 'Clear all' })}>
                <IconButton size="small" onClick={clearNotifications}>
                  <ClearIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        </Box>

        {/* Status indicators */}
        <Box
          sx={{
            px: 2,
            py: 1,
            bgcolor: 'grey.50',
            display: 'flex',
            gap: 1,
            alignItems: 'center',
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <Chip
            size="small"
            label={socketConnected ? t('connected', { defaultValue: 'Connected' }) : t('disconnected', { defaultValue: 'Disconnected' })}
            color={socketConnected ? 'success' : 'default'}
            sx={{ height: 22, fontSize: '0.7rem' }}
          />
          {pushEnabled && (
            <Chip
              size="small"
              label={t('pushEnabled', { defaultValue: 'Push enabled' })}
              color="info"
              sx={{ height: 22, fontSize: '0.7rem' }}
            />
          )}
        </Box>

        {/* Notification list */}
        <Box sx={{ maxHeight: 320, overflow: 'auto' }}>
          {notifications.length === 0 ? (
            <Box
              sx={{
                p: 4,
                textAlign: 'center',
              }}
            >
              <NotificationsIcon sx={{ fontSize: 48, color: 'grey.300', mb: 1 }} />
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                {t('noNotifications', { defaultValue: 'No notifications yet' })}
              </Typography>
            </Box>
          ) : (
            <List disablePadding>
              <AnimatePresence>
                {notifications.slice(0, 20).map((notification, index) => (
                  <motion.div
                    key={notification.id}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ delay: index * 0.05 }}
                  >
                    <ListItem
                      onClick={() => handleNotificationClick(notification)}
                      sx={{
                        cursor: 'pointer',
                        bgcolor: notification.read ? 'transparent' : 'action.hover',
                        '&:hover': {
                          bgcolor: 'action.selected',
                        },
                        border: notification.read ? 'none' : `1px solid ${designTokens.colors.primary.main}30`,
                        borderRadius: `${designTokens.borderRadius.small}px`,
                      }}
                    >
                      <ListItemIcon sx={{ minWidth: 40 }}>
                        {getNotificationIcon(notification.type)}
                      </ListItemIcon>
                      <ListItemText
                        primary={
                          <Typography
                            variant="body2"
                            sx={{
                              fontWeight: notification.read ? 400 : 600,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {notification.title}
                          </Typography>
                        }
                        secondary={
                          <Box>
                            <Typography
                              variant="caption"
                              sx={{
                                color: "text.secondary",
                                display: 'block',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                              }}>
                              {notification.message}
                            </Typography>
                            <Typography
                              variant="caption"
                              sx={{
                                color: "text.disabled",
                                fontSize: '0.65rem'
                              }}>
                              {formatTimestamp(notification.timestamp)}
                            </Typography>
                          </Box>
                        }
                      />
                    </ListItem>
                    {index < notifications.length - 1 && <Divider />}
                  </motion.div>
                ))}
              </AnimatePresence>
            </List>
          )}
        </Box>

        {/* Footer */}
        <Box
          sx={{
            p: 1.5,
            borderTop: 1,
            borderColor: 'divider',
            textAlign: 'center',
          }}
        >
          <Button
            size="small"
            onClick={() => {
              handleClose();
              navigate({ to: '/settings' });
            }}
          >
            {t('manageNotifications', { defaultValue: 'Manage notifications' })}
          </Button>
        </Box>
      </Popover>
    </>
  );
}
