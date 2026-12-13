import { useState } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  Box,
  Grid,
  Select,
  MenuItem,
  FormControl,
  Typography,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  Chip,
  Skeleton,
} from '@mui/material';
import {
  Person as PersonIcon,
  Groups as GroupsIcon,
  CalendarToday as CalendarIcon,
} from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { messagesApi, ActiveChat } from '../../services/api';
import { useAccountStore } from '../../store/accountStore';
import { ContactAvatar } from '../ContactAvatar';
import { SentimentEmoji } from '../ChatInsights/SentimentEmoji';
import { designTokens } from '../../theme';
import { formatDisplayName } from '../../utils/formatters';

type Period = 'day' | 'week' | 'month';

interface ChatListProps {
  chats: ActiveChat[];
  isLoading: boolean;
  emptyMessage: string;
  icon: React.ReactNode;
  accountId: string | null;
}

function ChatList({ chats, isLoading, emptyMessage, icon, accountId }: ChatListProps) {
  const { t } = useTranslation('dashboard');

  if (isLoading) {
    return (
      <List sx={{ py: 0 }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <ListItem key={i} sx={{ py: 1.5 }}>
            <ListItemAvatar>
              <Skeleton variant="circular" width={40} height={40} />
            </ListItemAvatar>
            <ListItemText
              primary={<Skeleton width="60%" />}
              secondary={<Skeleton width="40%" />}
            />
            <Skeleton variant="rectangular" width={80} height={32} sx={{ ml: 2, borderRadius: 2 }} />
          </ListItem>
        ))}
      </List>
    );
  }

  if (chats.length === 0) {
    return (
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
            backgroundColor: 'primary.50',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {icon}
        </Box>
        <Typography variant="body2" align="center" sx={{
          color: "text.secondary"
        }}>
          {emptyMessage}
        </Typography>
      </Box>
    );
  }

  const MAX_VISIBLE = 5;
  const visibleChats = chats.slice(0, MAX_VISIBLE);
  const hasMore = chats.length > MAX_VISIBLE;

  return (
    <Box>
      <List sx={{ py: 0 }}>
        {visibleChats.map((chat) => (
          <ListItem
            key={chat.chatId}
            sx={{
              py: 1.5,
              px: 2,
              borderRadius: `${designTokens.borderRadius.small}px`,
            }}
          >
            <ListItemAvatar>
              <ContactAvatar
                name={chat.chatName || chat.chatId}
                jid={chat.chatId}
                accountId={accountId}
                size="medium"
              />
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
                  {formatDisplayName(chat.chatName, null, chat.chatId)}
                </Typography>
              }
              secondary={
                <Typography variant="caption" sx={{
                  color: "text.secondary"
                }}>
                  {t('activeChats.messageCount', { count: chat.messageCount })}
                </Typography>
              }
            />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 1 }}>
              <Chip
                label={chat.messageCount}
                size="small"
                sx={{
                  bgcolor: 'primary.50',
                  color: 'primary.dark',
                  fontWeight: 500,
                  minWidth: 50,
                }}
              />
              {chat.sentiment && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <SentimentEmoji sentiment={chat.sentiment} size="small" />
                </Box>
              )}
            </Box>
          </ListItem>
        ))}
      </List>
      {hasMore && (
        <Box sx={{ px: 2, py: 1.5, textAlign: 'center' }}>
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              fontStyle: 'italic'
            }}>
            {t('activeChats.andMore', { count: chats.length - MAX_VISIBLE })}
          </Typography>
        </Box>
      )}
    </Box>
  );
}

export function ActiveChats() {
  const { t } = useTranslation('dashboard');
  const { selectedAccountId } = useAccountStore();
  const [period, setPeriod] = useState<Period>('week');

  const { data, isLoading } = useQuery({
    queryKey: ['active-chats', selectedAccountId, period],
    queryFn: () => messagesApi.getActiveChats(period),
    enabled: !!selectedAccountId,
    staleTime: 30000,
  });

  return (
    <Box sx={{ mb: { xs: 4, sm: 5 } }}>
      <Box
        sx={{
          mb: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 2,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CalendarIcon sx={{ color: 'text.secondary', fontSize: '1.25rem' }} />
          <Typography variant="h6" sx={{
            fontWeight: 600
          }}>
            {t('activeChats.title')}
          </Typography>
        </Box>
        <FormControl size="small" sx={{ minWidth: 140 }}>
          <Select
            value={period}
            onChange={(e) => setPeriod(e.target.value as Period)}
            sx={{
              borderRadius: `${designTokens.borderRadius.small}px`,
            }}
          >
            <MenuItem value="day">{t('activeChats.period.day')}</MenuItem>
            <MenuItem value="week">{t('activeChats.period.week')}</MenuItem>
            <MenuItem value="month">{t('activeChats.period.month')}</MenuItem>
          </Select>
        </FormControl>
      </Box>

      {/* Personal + Group Chats — flat layout */}
      <Grid container spacing={3} sx={{
        alignItems: "flex-start"
      }}>
        {/* Personal Chats */}
        <Grid
          size={{
            xs: 12,
            md: 6
          }}>
          <Box
            sx={{
              height: '100%',
              bgcolor: 'background.paper',
              borderRadius: `${designTokens.borderRadius.medium}px`,
              border: '1px solid',
              borderColor: 'divider',
            }}
          >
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
                  backgroundColor: 'primary.50',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'primary.main',
                }}
              >
                <PersonIcon fontSize="small" />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  variant="h6"
                  sx={{
                    fontWeight: 600,
                    fontSize: '1rem'
                  }}>
                  {t('activeChats.personalChats')}
                </Typography>
                {!isLoading && data && (
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>
                    {t('activeChats.chatCount', { count: data.personalChats.length })}
                  </Typography>
                )}
              </Box>
            </Box>
            <Box>
              <ChatList
                chats={data?.personalChats || []}
                isLoading={isLoading}
                emptyMessage={t('activeChats.empty.personal')}
                icon={<PersonIcon sx={{ fontSize: 40, color: 'primary.main' }} />}
                accountId={selectedAccountId}
              />
            </Box>
          </Box>
        </Grid>

        {/* Group Chats */}
        <Grid
          size={{
            xs: 12,
            md: 6
          }}>
          <Box
            sx={{
              height: '100%',
              bgcolor: 'background.paper',
              borderRadius: `${designTokens.borderRadius.medium}px`,
              border: '1px solid',
              borderColor: 'divider',
            }}
          >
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
                  backgroundColor: 'secondary.50',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'secondary.main',
                }}
              >
                <GroupsIcon fontSize="small" />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  variant="h6"
                  sx={{
                    fontWeight: 600,
                    fontSize: '1rem'
                  }}>
                  {t('activeChats.groupChats')}
                </Typography>
                {!isLoading && data && (
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>
                    {t('activeChats.chatCount', { count: data.groupChats.length })}
                  </Typography>
                )}
              </Box>
            </Box>
            <Box>
              <ChatList
                chats={data?.groupChats || []}
                isLoading={isLoading}
                emptyMessage={t('activeChats.empty.group')}
                icon={<GroupsIcon sx={{ fontSize: 40, color: 'secondary.main' }} />}
                accountId={selectedAccountId}
              />
            </Box>
          </Box>
        </Grid>
      </Grid>
    </Box>
  );
}
