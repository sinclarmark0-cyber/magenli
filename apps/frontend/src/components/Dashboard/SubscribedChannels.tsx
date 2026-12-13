import { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  IconButton,
  Skeleton,
  Avatar,
  CircularProgress,
  Pagination,
} from '@mui/material';
import {
  RssFeed as RssFeedIcon,
  Refresh as RefreshIcon,
} from '@mui/icons-material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { whatsappApi } from '../../services/api';
import { useAccountStore } from '../../store/accountStore';
import { designTokens } from '../../theme';

const CHANNELS_PER_PAGE = 10;

export function SubscribedChannels() {
  const { t } = useTranslation('dashboard');
  const { selectedAccountId } = useAccountStore();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);

  const { data: channels, isLoading } = useQuery({
    queryKey: ['subscribed-channels', selectedAccountId],
    queryFn: () => whatsappApi.getChannels(selectedAccountId!),
    enabled: !!selectedAccountId,
  });

  const refreshMutation = useMutation({
    mutationFn: () => whatsappApi.refreshChannels(selectedAccountId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscribed-channels', selectedAccountId] });
    },
  });

  const totalPages = channels ? Math.ceil(channels.length / CHANNELS_PER_PAGE) : 0;
  const paginatedChannels = channels
    ? channels.slice((page - 1) * CHANNELS_PER_PAGE, page * CHANNELS_PER_PAGE)
    : [];

  const handleChangePage = (_: unknown, newPage: number) => {
    setPage(newPage);
  };

  useEffect(() => {
    setPage(1);
  }, [channels?.length]);

  return (
    <Box sx={{ mb: { xs: 4, sm: 5 } }}>
      <Box
        sx={{
          height: '100%',
          bgcolor: 'background.paper',
          borderRadius: `${designTokens.borderRadius.medium}px`,
          border: '1px solid',
          borderColor: 'divider',
        }}
      >
        {/* Header */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            px: 2,
            py: 1.5,
            borderBottom: '1px solid',
            borderColor: 'divider',
          }}
        >
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              backgroundColor: 'info.50',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'info.main',
            }}
          >
            <RssFeedIcon fontSize="small" />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography
              variant="h6"
              sx={{
                fontWeight: 600,
                fontSize: '1rem'
              }}>
              {t('subscribedChannels.title')}
            </Typography>
            {!isLoading && channels && (
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                {t('subscribedChannels.channelCount', { count: channels.length })}
              </Typography>
            )}
          </Box>
          <IconButton
            onClick={() => refreshMutation.mutate()}
            disabled={refreshMutation.isPending || !selectedAccountId}
            title={t('subscribedChannels.refresh')}
            size="small"
            sx={{
              bgcolor: 'action.hover',
              '&:hover': { bgcolor: 'action.selected' },
            }}
          >
            {refreshMutation.isPending ? (
              <CircularProgress size={16} />
            ) : (
              <RefreshIcon fontSize="small" />
            )}
          </IconButton>
        </Box>

        {/* Content */}
        <Box>
          {isLoading ? (
            <List sx={{ py: 0 }}>
              {[1, 2, 3].map((i) => (
                <ListItem key={i} sx={{ py: 1.5, px: 2 }}>
                  <ListItemAvatar>
                    <Skeleton variant="circular" width={40} height={40} />
                  </ListItemAvatar>
                  <ListItemText
                    primary={<Skeleton width="60%" />}
                    secondary={<Skeleton width="40%" />}
                  />
                </ListItem>
              ))}
            </List>
          ) : !channels || channels.length === 0 ? (
            <Box
              sx={{
                py: 6,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
              }}
            >
              <Box
                sx={{
                  width: 80,
                  height: 80,
                  borderRadius: '50%',
                  backgroundColor: 'info.50',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <RssFeedIcon sx={{ fontSize: 40, color: 'info.main' }} />
              </Box>
              <Typography variant="body2" align="center" sx={{
                color: "text.secondary"
              }}>
                {t('subscribedChannels.empty')}
              </Typography>
            </Box>
          ) : (
            <>
              <List sx={{ py: 0 }}>
                {paginatedChannels.map((channel) => (
                  <ListItem
                    key={channel.id}
                    sx={{
                      py: 1.5,
                      px: 2,
                      borderRadius: `${designTokens.borderRadius.small}px`,
                    }}
                  >
                    <ListItemAvatar>
                      <Avatar sx={{ bgcolor: 'info.50', color: 'info.main' }}>
                        {channel.channelName.charAt(0).toUpperCase()}
                      </Avatar>
                    </ListItemAvatar>
                    <ListItemText
                      primary={
                        <Typography
                          variant="body2"
                          sx={{
                            fontWeight: 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}>
                          {channel.channelName}
                        </Typography>
                      }
                      secondary={
                        <Typography variant="caption" sx={{
                          color: "text.secondary"
                        }}>
                          {t('subscribedChannels.subscribed')}
                        </Typography>
                      }
                    />
                  </ListItem>
                ))}
              </List>
              {totalPages > 1 && (
                <Box sx={{ display: 'flex', justifyContent: 'center', py: 2, borderTop: '1px solid', borderColor: 'divider' }}>
                  <Pagination
                    count={totalPages}
                    page={page}
                    onChange={handleChangePage}
                    color="primary"
                    size="small"
                  />
                </Box>
              )}
            </>
          )}
        </Box>
      </Box>
    </Box>
  );
}
