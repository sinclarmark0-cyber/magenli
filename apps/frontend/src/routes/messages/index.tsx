import { useState, useMemo } from 'react';
import { createRoute, Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import {
  Container,
  Typography,
  Box,
  Paper,
  Chip,
  CircularProgress,
  LinearProgress,
  Alert,
  TextField,
  InputAdornment,
  IconButton,
  Tooltip,
  Stack,
  Collapse,
  Pagination,
  Button,
  ButtonGroup,
  Divider,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
} from '@mui/material';
import {
  Search,
  Clear,
  CheckCircle,
  HourglassEmpty,
  ErrorOutlineOutlined,
  Warning,
  Error,
  Image as ImageIcon,
  AudioFile,
  VideoFile,
  TextFields,
  InsertEmoticon,
  ExpandMore,
  ExpandLess,
  Person,
  Group,
  CalendarToday,
  AllInclusive,
  CallMade,
  CallReceived,
  DeleteOutlineOutlined,
  ArrowDownward,
  ArrowUpward,
  SentimentSatisfiedAlt,
  SentimentNeutral,
  SentimentDissatisfied,
} from '@mui/icons-material';
import { motion, AnimatePresence } from 'framer-motion';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { rootRoute } from '../__root';
import { messagesApi, statisticsApi, configApi, chatInsightsApi } from '../../services/api';
import type { Message } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { useAccountStore } from '../../store/accountStore';
import { AuthenticatedImage } from '../../components/AuthenticatedImage';
import { AuthenticatedVideo } from '../../components/AuthenticatedVideo';
import { AuthenticatedAudio } from '../../components/AuthenticatedAudio';
import { ContactAvatar } from '../../components/ContactAvatar';
import { AnimatedCard } from '../../components/ui/AnimatedCard';
import { formatDisplayName, isGenericSenderName, looksLikePhoneNumber } from '../../utils/formatters';

interface MessagesSearch {
  chatId?: string;
  hasDetection?: boolean;
  sentiment?: string;
}

export const messagesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/messages',
  validateSearch: (search: Record<string, unknown>): MessagesSearch => {
    return {
      chatId: typeof search.chatId === 'string' ? search.chatId : undefined,
      hasDetection: search.hasDetection === true || search.hasDetection === 'true',
      sentiment: typeof search.sentiment === 'string' ? search.sentiment : undefined,
    };
  },
  component: MessagesPage,
});

const messageTypeIcons: Record<string, React.ReactElement> = {
  TEXT: <TextFields fontSize="small" />,
  IMAGE: <ImageIcon fontSize="small" />,
  AUDIO: <AudioFile fontSize="small" />,
  VIDEO: <VideoFile fontSize="small" />,
  STICKER: <InsertEmoticon fontSize="small" />,
};

const messageTypeKeys = ['TEXT', 'IMAGE', 'AUDIO', 'VIDEO', 'STICKER'];

type ViewMode = 'flat' | 'byChat' | 'byType';
type SortBy = 'timestamp' | 'senderName';

function isGroupChat(chatId: string): boolean {
  return chatId.includes('@g.us');
}

function shouldBlurMessage(message: Message): boolean {
  if (message.fromMe) return false;
  if (message.detection) return false;
  if (isGroupChat(message.chatId)) return false;
  return true;
}

/** Score a name for quality — higher is better. */
function scoreName(name: string | undefined | null): number {
  if (!name) return 0;
  if (isGenericSenderName(name)) return 1;
  if (looksLikePhoneNumber(name)) return 2;
  return 3;
}

interface MessageGroup {
  key: string;
  label: string;
  chatId: string;
  messages: Message[];
  latestTimestamp: string;
}

function MessagesPage() {
  const { t, i18n } = useTranslation('messages');
  const { isAuthenticated } = useAuthStore();
  const { selectedAccountId } = useAccountStore();
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: messagesRoute.id });
  const search = useSearch({ from: messagesRoute.id });
  const chatIdFromSearch = search.chatId;
  const hasDetectionFromSearch = search.hasDetection;
  const sentimentFromSearch = search.sentiment;
  const [page, setPage] = useState(1);
  const [rowsPerPage] = useState(20);
  const [messageType, setMessageType] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());

  // Grouping / sorting state
  const [viewMode, setViewMode] = useState<ViewMode>('byChat');
  const [sortBy, setSortBy] = useState<SortBy>('timestamp');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [groupSummaries, setGroupSummaries] = useState<Record<string, string>>({});
  const [summaryLoading, setSummaryLoading] = useState<Record<string, boolean>>({});

  // Force flat view when a chat filter is active so the user sees the per-message list
  const effectiveViewMode: ViewMode = chatIdFromSearch ? 'flat' : viewMode;

  const toggleCard = (messageId: string) => {
    setExpandedCards(prev => {
      const newSet = new Set(prev);
      if (newSet.has(messageId)) {
        newSet.delete(messageId);
      } else {
        newSet.add(messageId);
      }
      return newSet;
    });
  };

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups(prev => {
      const newSet = new Set(prev);
      if (newSet.has(groupKey)) {
        newSet.delete(groupKey);
      } else {
        newSet.add(groupKey);
      }
      return newSet;
    });
  };

  // Redirect if not authenticated
  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  // Check privacy mode and redirect if enabled
  const { data: config } = useQuery({
    queryKey: ['config', selectedAccountId],
    queryFn: configApi.getConfig,
    enabled: !!selectedAccountId,
  });

  if (config?.privacyMode) {
    return <Navigate to="/privacy-monitor" />;
  }

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: [
      'messages',
      selectedAccountId,
      page,
      rowsPerPage,
      messageType || undefined,
      searchQuery || undefined,
      effectiveViewMode,
      chatIdFromSearch,
      hasDetectionFromSearch,
      sentimentFromSearch,
    ],
    queryFn: () =>
      messagesApi.getMessages(
        page,
        rowsPerPage,
        messageType || undefined,
        searchQuery || undefined,
        effectiveViewMode === 'flat' ? undefined : effectiveViewMode,
        chatIdFromSearch,
        hasDetectionFromSearch,
        sentimentFromSearch,
      ),
    placeholderData: (previousData) => previousData,
    enabled: !!selectedAccountId,
  });

  // When a sentiment filter is active, fetch the chat's insight row so an empty
  // list can be explained (last analysis date + claimed count) instead of
  // showing a generic "no messages" message
  const { data: chatInsights, isLoading: chatInsightsLoading } = useQuery({
    queryKey: ['chatInsights', selectedAccountId],
    queryFn: () => chatInsightsApi.getChatInsights(selectedAccountId),
    enabled: !!selectedAccountId && !!chatIdFromSearch && !!sentimentFromSearch,
  });

  const insightForChat = chatInsights?.find((ci) => ci.chatId === chatIdFromSearch);
  const sentimentInsightCount =
    sentimentFromSearch === 'positive'
      ? insightForChat?.positiveCount ?? 0
      : sentimentFromSearch === 'neutral'
        ? insightForChat?.neutralCount ?? 0
        : insightForChat?.negativeCount ?? 0;

  const reanalyzeMutation = useMutation({
    mutationFn: () => chatInsightsApi.triggerGenerate(chatIdFromSearch),
    onSuccess: () => {
      // The background job needs time to complete; refresh shortly after the
      // queue picks it up and once more when the LLM call is likely done so
      // newly labeled messages appear in the filtered list
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['chatInsights'] });
        void queryClient.invalidateQueries({ queryKey: ['messages'] });
      }, 2000);
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['chatInsights'] });
        void queryClient.invalidateQueries({ queryKey: ['messages'] });
      }, 30000);
    },
  });

  // Fetch global statistics for accurate counts
  const { data: stats } = useQuery({
    queryKey: ['statistics', selectedAccountId],
    queryFn: () => statisticsApi.getStatistics(),
    staleTime: 30000,
    enabled: !!selectedAccountId,
  });

  const handleChangePage = (_: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleTypeChange = (type: string) => {
    setMessageType(type);
    setPage(1);
  };

  const handleSearch = () => {
    setSearchQuery(searchInput);
    setPage(1);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setSearchQuery('');
    setPage(1);
  };

  const handleClearChatFilter = () => {
    navigate({
      to: '/messages',
      replace: true,
      search: {
        chatId: undefined,
        hasDetection: hasDetectionFromSearch,
        sentiment: sentimentFromSearch,
      },
    } as any);
    setPage(1);
  };

  const handleClearSentimentFilter = () => {
    navigate({
      to: '/messages',
      replace: true,
      search: {
        chatId: chatIdFromSearch,
        hasDetection: hasDetectionFromSearch,
        sentiment: undefined,
      },
    } as any);
    setPage(1);
  };

  const handleKeyPress = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      handleSearch();
    }
  };

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    setPage(1);
  };

  const handleSortByChange = (value: SortBy) => {
    setSortBy(value);
    setPage(1);
  };

  const toggleSortOrder = () => {
    setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc');
    setPage(1);
  };

  const handleSummarize = async (groupKey: string, chatId: string) => {
    if (!selectedAccountId) return;
    if (groupSummaries[groupKey] !== undefined) return;

    setSummaryLoading(prev => ({ ...prev, [groupKey]: true }));
    try {
      const result = await messagesApi.getConversationSummary(chatId);
      setGroupSummaries(prev => ({ ...prev, [groupKey]: result.summary }));
    } catch (err: any) {
      setGroupSummaries(prev => ({ ...prev, [groupKey]: t('summary.error') }));
    } finally {
      setSummaryLoading(prev => ({ ...prev, [groupKey]: false }));
    }
  };

  // Filter out empty messages (no content, no media, no detection)
  const rawMessages = (data?.data || []).filter(
    (msg) => msg.content || msg.hasMedia || msg.detection
  );

  // Sort comparator
  const compareMessages = (a: Message, b: Message): number => {
    let comparison = 0;
    if (sortBy === 'timestamp') {
      comparison = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    } else if (sortBy === 'senderName') {
      comparison = (a.senderName || '').localeCompare(b.senderName || '');
    }
    return sortOrder === 'desc' ? -comparison : comparison;
  };

  // Grouping logic
  const groupedMessages = useMemo<MessageGroup[] | null>(() => {
    if (effectiveViewMode === 'flat') return null;

    const groupsMap = new Map<string, MessageGroup>();

    for (const msg of rawMessages) {
      let groupKey: string;
      let groupLabel: string;
      let groupChatId: string;

      if (effectiveViewMode === 'byChat') {
        groupKey = msg.chatId;
        groupLabel = msg.chatName || msg.chatId;
        groupChatId = msg.chatId;
      } else {
        // byType
        const isGroup = isGroupChat(msg.chatId);
        groupKey = isGroup ? 'GROUP' : 'PRIVATE';
        groupLabel = isGroup ? t('badges.group') : t('badges.private');
        groupChatId = msg.chatId;
      }

      if (!groupsMap.has(groupKey)) {
        groupsMap.set(groupKey, {
          key: groupKey,
          label: groupLabel,
          chatId: groupChatId,
          messages: [],
          latestTimestamp: msg.timestamp,
        });
      }

      const group = groupsMap.get(groupKey)!;
      group.messages.push(msg);
      if (new Date(msg.timestamp) > new Date(group.latestTimestamp)) {
        group.latestTimestamp = msg.timestamp;
      }
    }

    // Improve group labels by picking the best name from all messages in the group
    for (const group of groupsMap.values()) {
      const isGroup = isGroupChat(group.chatId);
      let bestLabel = group.label;
      let bestScore = scoreName(bestLabel);

      for (const msg of group.messages) {
        const chatNameScore = scoreName(msg.chatName);
        if (chatNameScore > bestScore) {
          bestScore = chatNameScore;
          bestLabel = msg.chatName!;
        }

        // For private chats, also consider the correspondent's senderName
        if (!isGroup && !msg.fromMe) {
          const senderNameScore = scoreName(msg.senderName);
          if (senderNameScore > bestScore) {
            bestScore = senderNameScore;
            bestLabel = msg.senderName;
          }
        }
      }

      group.label = bestLabel;
    }

    // Sort messages within each group
    for (const group of groupsMap.values()) {
      group.messages.sort(compareMessages);
    }

    // Sort groups by latest message timestamp (descending)
    return Array.from(groupsMap.values()).sort((a, b) => {
      return new Date(b.latestTimestamp).getTime() - new Date(a.latestTimestamp).getTime();
    });
  }, [rawMessages, effectiveViewMode, sortBy, sortOrder, t]);

  // For flat view, sort the entire list
  const sortedFlatMessages = useMemo(() => {
    if (effectiveViewMode !== 'flat') return rawMessages;
    return [...rawMessages].sort(compareMessages);
  }, [rawMessages, effectiveViewMode, sortBy, sortOrder]);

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

  if (!data) {
    return null;
  }

  const messagesToRender = effectiveViewMode === 'flat' ? sortedFlatMessages : rawMessages;

  return (
    <Container maxWidth="lg">
      {/* Thin top bar for background refetches (first load uses the full spinner above) */}
      {isFetching && !isLoading && (
        <LinearProgress
          sx={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: (theme) => theme.zIndex.appBar + 1,
          }}
        />
      )}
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

        {/* Statistics Summary */}
        <Paper
          variant="outlined"
          sx={{
            p: { xs: 1.5, sm: 2 },
            mb: { xs: 2, sm: 3 },
            borderRadius: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: { xs: 'space-between', sm: 'flex-start' },
            gap: { sm: 4 },
          }}
        >
          {[
            {
              label: t('stats.total'),
              value: stats?.totalMessages ?? (effectiveViewMode === 'flat' ? data?.total : 0) ?? 0,
              icon: <AllInclusive sx={{ fontSize: { xs: 18, sm: 20 } }} />,
              color: 'primary.main',
            },
            {
              label: t('stats.analyzed'),
              value: stats?.analyzedMessages ?? 0,
              icon: <CheckCircle sx={{ fontSize: { xs: 18, sm: 20 } }} />,
              color: 'success.main',
            },
            {
              label: t('stats.withDetections'),
              value: stats?.totalDetections ?? 0,
              icon: <Warning sx={{ fontSize: { xs: 18, sm: 20 } }} />,
              color: 'warning.main',
            },
          ].map((stat, index) => (
            <Box
              key={stat.label}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: { xs: 1, sm: 1.5 },
                minWidth: 0,
                ...(index > 0 && {
                  borderLeft: { xs: 'none', sm: '1px solid' },
                  borderColor: { sm: 'divider' },
                  pl: { sm: 4 },
                }),
              }}
            >
              <Box sx={{ color: stat.color, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                {stat.icon}
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant="caption"
                  noWrap
                  sx={{
                    color: "text.secondary",
                    display: 'block',
                    lineHeight: 1.3
                  }}>
                  {stat.label}
                </Typography>
                <Typography
                  variant="h6"
                  sx={{
                    fontWeight: 600,
                    lineHeight: 1.3,
                    fontSize: { xs: '1.125rem', sm: '1.25rem' }
                  }}>
                  {stat.value}
                </Typography>
              </Box>
            </Box>
          ))}
        </Paper>

        {/* Filters, Search, View Mode, Sort */}
        <Stack spacing={3} sx={{ mb: 4 }}>
          {/* Active chat/detections filter chip */}
          {chatIdFromSearch && (
            <Box>
              <Chip
                label={t('filters.showingMessagesForChat', {
                  chatName:
                    data?.data.find((m) => m.chatName && !m.fromMe)?.chatName ||
                    data?.data.find((m) => m.chatName)?.chatName ||
                    chatIdFromSearch,
                })}
                onDelete={handleClearChatFilter}
                color="error"
                sx={{ fontWeight: 500 }}
              />
            </Box>
          )}

          {/* Active sentiment filter chip */}
          {sentimentFromSearch && (
            <Box>
              <Chip
                label={t('filters.showingMessagesForSentiment', {
                  sentiment: t(`filters.sentimentLabels.${sentimentFromSearch}`),
                })}
                onDelete={handleClearSentimentFilter}
                color="error"
                sx={{ fontWeight: 500 }}
              />
            </Box>
          )}

          {/* Pill-style Type Filters */}
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>
              {t('filters.filterByType')}
            </Typography>
            <Stack direction="row" spacing={1} useFlexGap sx={{
              flexWrap: "wrap"
            }}>
              <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                <Button
                  variant={messageType === '' ? 'contained' : 'outlined'}
                  size="medium"
                  startIcon={<AllInclusive />}
                  onClick={() => handleTypeChange('')}
                  sx={{
                    borderRadius: 8,
                    textTransform: 'none',
                    fontWeight: 600,
                    ...(messageType === '' && {
                      background: 'linear-gradient(135deg, #10B981 0%, #34D399 100%)',
                      color: 'white',
                    }),
                  }}
                >
                  {t('filters.allTypes')}
                </Button>
              </motion.div>
              {messageTypeKeys.map((key) => (
                <motion.div key={key} whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                  <Button
                    variant={messageType === key ? 'contained' : 'outlined'}
                    size="medium"
                    startIcon={messageTypeIcons[key]}
                    onClick={() => handleTypeChange(key)}
                    sx={{
                      borderRadius: 8,
                      textTransform: 'none',
                      fontWeight: 600,
                      ...(messageType === key && {
                        background: 'linear-gradient(135deg, #10B981 0%, #34D399 100%)',
                        color: 'white',
                      }),
                    }}
                  >
                    {t(`types.${key}`)}
                  </Button>
                </motion.div>
              ))}
            </Stack>
          </Box>

          {/* View Mode Toggle + Sort Controls */}
          <Stack
            direction="row"
            spacing={2}
            useFlexGap
            sx={{
              flexWrap: "wrap",
              alignItems: "center"
            }}>
            {/* View Mode */}
            <ButtonGroup variant="outlined" size="small" disabled={!!chatIdFromSearch}>
              {(['flat', 'byChat', 'byType'] as ViewMode[]).map((mode) => (
                <Button
                  key={mode}
                  onClick={() => handleViewModeChange(mode)}
                  variant={effectiveViewMode === mode ? 'contained' : 'outlined'}
                  sx={{
                    textTransform: 'none',
                    fontWeight: 600,
                    ...(effectiveViewMode === mode && {
                      background: 'linear-gradient(135deg, #10B981 0%, #34D399 100%)',
                      color: 'white',
                    }),
                  }}
                >
                  {t(`viewMode.${mode}`)}
                </Button>
              ))}
            </ButtonGroup>

            {/* Sort By */}
            <FormControl size="small" sx={{ minWidth: 120 }}>
              <InputLabel shrink>{t('sort.label')}</InputLabel>
              <Select
                value={sortBy}
                onChange={(e) => handleSortByChange(e.target.value as SortBy)}
                displayEmpty
                notched
                label={t('sort.label')}
              >
                <MenuItem value="timestamp">{t('sort.timestamp')}</MenuItem>
                <MenuItem value="senderName">{t('sort.senderName')}</MenuItem>
              </Select>
            </FormControl>

            {/* Sort Order Toggle */}
            <Tooltip title={sortOrder === 'desc' ? t('sort.descending') : t('sort.ascending')}>
              <IconButton onClick={toggleSortOrder} size="small">
                {sortOrder === 'desc' ? <ArrowDownward /> : <ArrowUpward />}
              </IconButton>
            </Tooltip>
          </Stack>

          {/* Enhanced Search Bar */}
          <Box
            component={motion.div}
            whileFocus={{ scale: 1.01 }}
            sx={{ position: 'relative' }}
          >
            <TextField
              fullWidth
              placeholder={t('search.placeholder')}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyPress={handleKeyPress}
              sx={{
                '& .MuiOutlinedInput-root': {
                  borderRadius: 3,
                  transition: 'all 0.3s ease',
                  '&:focus-within': {
                    boxShadow: '0 0 0 3px rgba(16, 185, 129, 0.1)',
                  },
                },
              }}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <Search />
                    </InputAdornment>
                  ),
                  endAdornment: searchInput && (
                    <InputAdornment position="end">
                      <IconButton size="small" onClick={handleClearSearch}>
                        <Clear />
                      </IconButton>
                    </InputAdornment>
                  ),
                }
              }}
            />
          </Box>
        </Stack>

        {/* Messages */}
        <Stack spacing={1}>
          {messagesToRender.length === 0 ? (
            <AnimatedCard>
              <Box sx={{ py: 8, textAlign: 'center' }}>
                {sentimentFromSearch && !searchQuery ? (
                  <>
                    <Typography variant="h6" gutterBottom sx={{
                      color: "text.secondary"
                    }}>
                      {t('sentimentEmpty.title', {
                        sentiment: t(`filters.sentimentLabels.${sentimentFromSearch}`),
                      })}
                    </Typography>
                    {chatInsightsLoading ? (
                      <CircularProgress size={20} sx={{ mt: 1 }} />
                    ) : insightForChat?.lastAnalyzed && sentimentInsightCount > 0 ? (
                      <Typography
                        variant="body2"
                        gutterBottom
                        sx={{
                          color: "text.secondary",
                          maxWidth: 520,
                          mx: 'auto'
                        }}>
                        {t('sentimentEmpty.analyzedDescription', {
                          date: new Date(insightForChat.lastAnalyzed).toLocaleDateString(
                            i18n.language,
                            { dateStyle: 'medium' },
                          ),
                          count: sentimentInsightCount,
                          sentiment: t(`filters.sentimentLabels.${sentimentFromSearch}`),
                        })}
                      </Typography>
                    ) : (
                      <Typography
                        variant="body2"
                        gutterBottom
                        sx={{
                          color: "text.secondary",
                          maxWidth: 520,
                          mx: 'auto'
                        }}>
                        {t('sentimentEmpty.noAnalysisDescription')}
                      </Typography>
                    )}
                    {chatIdFromSearch && (
                      <Button
                        variant="outlined"
                        sx={{ mt: 2 }}
                        disabled={reanalyzeMutation.isPending || reanalyzeMutation.isSuccess}
                        onClick={() => reanalyzeMutation.mutate()}
                      >
                        {reanalyzeMutation.isSuccess
                          ? t('sentimentEmpty.queued')
                          : t('sentimentEmpty.reanalyze')}
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <Typography variant="h6" gutterBottom sx={{
                      color: "text.secondary"
                    }}>
                      {searchQuery ? t('search.noResults') : t('noMessages')}
                    </Typography>
                    <Typography variant="body2" sx={{
                      color: "text.secondary"
                    }}>
                      {searchQuery ? t('search.adjustTerms') : t('noMessagesDescription')}
                    </Typography>
                  </>
                )}
              </Box>
            </AnimatedCard>
          ) : effectiveViewMode === 'flat' ? (
            /* Flat View */
            <AnimatePresence mode="popLayout">
              {sortedFlatMessages.map((message, index) => (
                <MessageCard
                  key={message.id}
                  message={message}
                  index={index}
                  isExpanded={expandedCards.has(message.id)}
                  onToggle={() => toggleCard(message.id)}
                  selectedAccountId={selectedAccountId}
                />
              ))}
            </AnimatePresence>
          ) : (
            /* Grouped View */
            <AnimatePresence mode="popLayout">
              {groupedMessages?.map((group, groupIndex) => {
                const isGroupExpanded = expandedGroups.has(group.key);
                const isGroupChatFlag = isGroupChat(group.chatId);

                return (
                  <motion.div
                    key={group.key}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -20 }}
                    transition={{ duration: 0.3, delay: Math.min(groupIndex, 10) * 0.05 }}
                  >
                    <Accordion
                      expanded={isGroupExpanded}
                      onChange={() => toggleGroup(group.key)}
                      slotProps={{ transition: { unmountOnExit: true } }}
                      sx={{
                        '&:before': { display: 'none' },
                        boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                        borderRadius: 2,
                        overflow: 'hidden',
                        bgcolor: 'background.paper',
                      }}
                    >
                      <AccordionSummary
                        expandIcon={<ExpandMore />}
                        sx={{
                          px: 3,
                          py: 1,
                          '& .MuiAccordionSummary-content': {
                            alignItems: 'center',
                            gap: 2,
                          },
                        }}
                      >
                        {effectiveViewMode === 'byChat' ? (
                          <ContactAvatar
                            name={group.label}
                            jid={group.chatId}
                            accountId={selectedAccountId}
                            size="medium"
                          />
                        ) : (
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 40,
                              height: 40,
                              borderRadius: 2,
                              bgcolor: 'action.hover',
                            }}
                          >
                            {isGroupChatFlag ? <Group /> : <Person />}
                          </Box>
                        )}

                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography variant="subtitle1" noWrap sx={{
                            fontWeight: 600
                          }}>
                            {group.label}
                          </Typography>
                          <Typography variant="caption" sx={{
                            color: "text.secondary"
                          }}>
                            <CalendarToday sx={{ fontSize: 12, verticalAlign: 'middle', mr: 0.5 }} />
                            {new Date(group.latestTimestamp).toLocaleDateString()}{' '}
                            {new Date(group.latestTimestamp).toLocaleTimeString()}
                          </Typography>
                        </Box>

                        <Chip
                          label={`${group.messages.length} ${group.messages.length === 1 ? 'message' : 'messages'}`}
                          size="small"
                          sx={{
                            bgcolor: 'rgba(16, 185, 129, 0.1)',
                            color: '#059669',
                            fontWeight: 600,
                            border: '1px solid rgba(16, 185, 129, 0.3)',
                          }}
                        />
                      </AccordionSummary>

                      <AccordionDetails sx={{ px: 2, pb: 2, pt: 0 }}>
                        <Stack spacing={2}>
                          {/* Summary Card */}
                          {effectiveViewMode === 'byChat' && (
                            <>
                              {groupSummaries[group.key] ? (
                                <Paper
                                  variant="outlined"
                                  sx={{
                                    p: 2,
                                    borderRadius: 2,
                                    bgcolor: 'rgba(16, 185, 129, 0.08)',
                                    borderColor: 'rgba(16, 185, 129, 0.3)',
                                  }}
                                >
                                  <Typography variant="subtitle2" gutterBottom sx={{
                                    fontWeight: 600
                                  }}>
                                    {t('summary.title')}
                                  </Typography>
                                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                                    {groupSummaries[group.key]}
                                  </Typography>
                                </Paper>
                              ) : (
                                <Box>
                                  <Button
                                    variant="outlined"
                                    size="small"
                                    onClick={() => handleSummarize(group.key, group.chatId)}
                                    disabled={summaryLoading[group.key]}
                                    startIcon={summaryLoading[group.key] ? <CircularProgress size={16} /> : undefined}
                                    sx={{
                                      textTransform: 'none',
                                      borderRadius: 2,
                                      fontWeight: 600,
                                    }}
                                  >
                                    {summaryLoading[group.key] ? t('summary.loading') : t('summary.button')}
                                  </Button>
                                </Box>
                              )}
                            </>
                          )}

                          <AnimatePresence mode="popLayout">
                            {group.messages.map((message, index) => (
                              <MessageCard
                                key={message.id}
                                message={message}
                                index={index}
                                isExpanded={expandedCards.has(message.id)}
                                onToggle={() => toggleCard(message.id)}
                                selectedAccountId={selectedAccountId}
                              />
                            ))}
                          </AnimatePresence>
                        </Stack>
                      </AccordionDetails>
                    </Accordion>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          )}
        </Stack>

        {/* Pagination */}
        {data && data.total > 0 && (
          <Box sx={{ display: 'flex', justifyContent: 'center', mt: 4 }}>
            <Pagination
              count={Math.ceil(data.total / rowsPerPage)}
              page={page}
              onChange={handleChangePage}
              color="primary"
              size="large"
              showFirstButton
              showLastButton
            />
          </Box>
        )}
      </Box>
    </Container>
  );
}

/* ------------------------------------------------------------------ */
/* Message Card Sub-component                                          */
/* ------------------------------------------------------------------ */

interface MessageCardProps {
  message: Message;
  index: number;
  isExpanded: boolean;
  onToggle: () => void;
  selectedAccountId: string | null;
}

function MessageCard({ message, index, isExpanded, onToggle, selectedAccountId }: MessageCardProps) {
  const { t } = useTranslation('messages');
  const [isRevealed, setIsRevealed] = useState(false);

  const isFailed = message.content?.startsWith('[FAILED]');
  const blurMessage = shouldBlurMessage(message);
  const isBlurred = blurMessage && !isRevealed;

  const borderColor = message.detection
    ? '#ef4444'
    : message.failureReason
      ? '#ef4444'
      : message.isAnalyzed
        ? '#10B981'
        : '#f59e0b';

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.3, delay: Math.min(index, 10) * 0.05 }}
    >
      <Paper
        component={motion.div}
        whileHover={message.detection || message.hasMedia ? { y: -4, boxShadow: '0 8px 16px rgba(0,0,0,0.1)' } : undefined}
        sx={{
          position: 'relative',
          overflow: 'hidden',
          transition: 'all 0.3s ease',
          cursor: (message.detection || message.hasMedia) ? 'pointer' : 'default',
          '&::before': {
            content: '""',
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: '4px',
            background: borderColor,
          },
        }}
        onClick={(message.detection || message.hasMedia) ? onToggle : undefined}
      >
        <Box sx={{ py: 2, px: 3, pl: 4 }}>
          {/* Header Row */}
          <Stack
            direction="row"
            spacing={2}
            sx={{
              alignItems: "flex-start",
              mb: 2
            }}>
            {/* Type Icon */}
            <Tooltip title={t(`types.${message.type}`) || message.type}>
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 40,
                  height: 40,
                  borderRadius: 2,
                  bgcolor: 'action.hover',
                }}
              >
                {messageTypeIcons[message.type] || <TextFields />}
              </Box>
            </Tooltip>

            {/* Sender and Metadata */}
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5, flexWrap: 'wrap' }}>
                <ContactAvatar
                  name={message.senderName}
                  jid={message.senderId}
                  accountId={selectedAccountId}
                  size="medium"
                />
                {isGenericSenderName(message.senderName) && (
                  <Tooltip title={t('badges.unknownSenderTooltip')}>
                    <Warning sx={{ fontSize: 16, color: 'warning.main' }} />
                  </Tooltip>
                )}
                <Typography variant="subtitle1" noWrap sx={{
                  fontWeight: "600"
                }}>
                  {isGenericSenderName(message.senderName) && message.chatName
                    ? t('badges.unknownSenderInGroup', { groupName: message.chatName })
                    : formatDisplayName(message.senderName, message.senderId)
                  }
                </Typography>
                <Chip
                  icon={isGroupChat(message.chatId) ? <Group /> : <Person />}
                  label={isGroupChat(message.chatId) ? (message.chatName || t('badges.group')) : t('badges.private')}
                  size="small"
                  variant="outlined"
                  sx={{ height: 24, maxWidth: 200 }}
                />
                <Chip
                  icon={message.fromMe ? <CallMade /> : <CallReceived />}
                  label={message.fromMe ? t('badges.sent') : t('badges.received')}
                  size="small"
                  variant={message.fromMe ? 'filled' : 'outlined'}
                  color={message.fromMe ? 'info' : 'default'}
                  sx={{ height: 24 }}
                />
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <CalendarToday sx={{ fontSize: 14, color: 'text.secondary' }} />
                <Typography variant="caption" sx={{
                  color: "text.secondary"
                }}>
                  {new Date(message.timestamp).toLocaleDateString()} {t('details.at')}{' '}
                  {new Date(message.timestamp).toLocaleTimeString()}
                </Typography>
              </Box>
            </Box>

            {/* Status Badges */}
            <Stack direction="row" spacing={1} sx={{
              alignItems: "center"
            }}>
              {message.failureReason ? (
                <Tooltip title={t('status.failedTooltip', { reason: message.failureReason })}>
                  <Chip
                    icon={<ErrorOutlineOutlined />}
                    label={t('status.failed')}
                    size="small"
                    color="error"
                    variant="outlined"
                  />
                </Tooltip>
              ) : message.isAnalyzed ? (
                <Chip
                  icon={<CheckCircle />}
                  label={t('status.analyzed')}
                  size="small"
                  color="success"
                  variant="outlined"
                />
              ) : (
                <Chip
                  icon={<HourglassEmpty />}
                  label={t('status.pending')}
                  size="small"
                  color="warning"
                  variant="outlined"
                />
              )}
              {message.detection ? (
                <Tooltip title={`${message.detection.category} (${message.detection.confidence}%)`}>
                  <Chip
                    icon={<Warning />}
                    label={message.detection.category.replace(/_/g, ' ')}
                    size="small"
                    color="error"
                  />
                </Tooltip>
              ) : message.sentiment ? (
                <Tooltip title={t(`status.sentimentTooltip.${message.sentiment}`)}>
                  <Chip
                    icon={
                      message.sentiment === 'negative' ? (
                        <SentimentDissatisfied />
                      ) : message.sentiment === 'positive' ? (
                        <SentimentSatisfiedAlt />
                      ) : (
                        <SentimentNeutral />
                      )
                    }
                    label={t(`status.sentimentLabels.${message.sentiment}`)}
                    size="small"
                    color={
                      message.sentiment === 'negative'
                        ? 'error'
                        : message.sentiment === 'positive'
                        ? 'success'
                        : 'default'
                    }
                    variant={message.sentiment === 'neutral' ? 'outlined' : 'filled'}
                  />
                </Tooltip>
              ) : (
                <Chip
                  label={t('status.clean')}
                  size="small"
                  color="default"
                  variant="outlined"
                />
              )}
              {message.revokedOnWhatsAppAt && (
                <Tooltip title={t('badges.whatsappDeleted')}>
                  <Chip
                    icon={<DeleteOutlineOutlined />}
                    label={t('badges.whatsappDeleted')}
                    size="small"
                    color="warning"
                    variant="outlined"
                  />
                </Tooltip>
              )}
              {(message.detection || message.hasMedia) && (
                <IconButton size="small">
                  {isExpanded ? <ExpandLess /> : <ExpandMore />}
                </IconButton>
              )}
            </Stack>
          </Stack>

          {/* Content Preview */}
          <Box sx={{ mb: 1 }}>
            {message.content && (
              blurMessage ? (
                <BlurredContent
                  isBlurred={isBlurred}
                  onReveal={() => setIsRevealed(true)}
                  onHide={() => setIsRevealed(false)}
                  label={t('blur.showMessage')}
                  hideLabel={t('blur.hideMessage')}
                >
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.secondary",
                      display: '-webkit-box',
                      WebkitLineClamp: isExpanded ? 'unset' : 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word'
                    }}>
                    {message.content}
                  </Typography>
                </BlurredContent>
              ) : (
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    display: '-webkit-box',
                    WebkitLineClamp: isExpanded ? 'unset' : 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word'
                  }}>
                  {message.content}
                </Typography>
              )
            )}
            {!message.content && !message.hasMedia && (
              <Typography
                variant="body2"
                sx={{
                  color: "text.secondary",
                  fontStyle: "italic"
                }}>
                {t(`details.noContentByType.${message.type}`) || t('details.noContent')}
              </Typography>
            )}
          </Box>

          {/* Expanded Content */}
          <Collapse in={isExpanded}>
            <Divider sx={{ my: 2 }} />
            <Stack spacing={2}>
              {/* Media */}
              {message.hasMedia && (message.type === 'IMAGE' || message.type === 'STICKER') && (
                <Box>
                  <Typography variant="subtitle2" gutterBottom sx={{
                    fontWeight: "600"
                  }}>
                    {t('details.attachedMedia')}
                  </Typography>
                  {blurMessage ? (
                    <BlurredContent
                      isBlurred={isBlurred}
                      onReveal={() => setIsRevealed(true)}
                      onHide={() => setIsRevealed(false)}
                      label={t('blur.showMedia')}
                      hideLabel={t('blur.hideMedia')}
                    >
                      <AuthenticatedImage
                        src={`/messages/${message.id}/media`}
                        alt="Message media"
                        style={{ maxHeight: 300, maxWidth: '100%', borderRadius: 8 }}
                      />
                    </BlurredContent>
                  ) : (
                    <AuthenticatedImage
                      src={`/messages/${message.id}/media`}
                      alt="Message media"
                      style={{ maxHeight: 300, maxWidth: '100%', borderRadius: 8 }}
                    />
                  )}
                </Box>
              )}

              {/* Video */}
              {message.hasMedia && message.type === 'VIDEO' && (
                <Box>
                  <Typography variant="subtitle2" gutterBottom sx={{
                    fontWeight: "600"
                  }}>
                    {t('details.attachedMedia')}
                  </Typography>
                  {blurMessage ? (
                    <BlurredContent
                      isBlurred={isBlurred}
                      onReveal={() => setIsRevealed(true)}
                      onHide={() => setIsRevealed(false)}
                      label={t('blur.showMedia')}
                      hideLabel={t('blur.hideMedia')}
                    >
                      <AuthenticatedVideo
                        src={`/messages/${message.id}/media`}
                        style={{ maxHeight: 300, maxWidth: '100%', borderRadius: 8 }}
                      />
                    </BlurredContent>
                  ) : (
                    <AuthenticatedVideo
                      src={`/messages/${message.id}/media`}
                      style={{ maxHeight: 300, maxWidth: '100%', borderRadius: 8 }}
                    />
                  )}
                </Box>
              )}

              {/* Audio */}
              {message.hasMedia && message.type === 'AUDIO' && (
                <Box>
                  <Typography variant="subtitle2" gutterBottom sx={{
                    fontWeight: "600"
                  }}>
                    {t('details.attachedMedia')}
                  </Typography>
                  {blurMessage ? (
                    <BlurredContent
                      isBlurred={isBlurred}
                      onReveal={() => setIsRevealed(true)}
                      onHide={() => setIsRevealed(false)}
                      label={t('blur.showMedia')}
                      hideLabel={t('blur.hideMedia')}
                    >
                      <AuthenticatedAudio
                        src={`/messages/${message.id}/media`}
                        style={{ borderRadius: 8 }}
                      />
                    </BlurredContent>
                  ) : (
                    <AuthenticatedAudio
                      src={`/messages/${message.id}/media`}
                      style={{ borderRadius: 8 }}
                    />
                  )}
                </Box>
              )}

              {/* Detection Details */}
              {message.detection && (
                <Box>
                  <Typography variant="subtitle2" gutterBottom sx={{
                    fontWeight: "600"
                  }}>
                    {t('details.detectionDetails')}
                  </Typography>
                  <Alert severity="error" sx={{ mt: 1 }}>
                    <Typography variant="body2" gutterBottom sx={{
                      fontWeight: "600"
                    }}>
                      {t('details.category')}: {message.detection.category.replace(/_/g, ' ')}
                    </Typography>
                    <Typography variant="body2" gutterBottom>
                      {t('details.confidence')}: {message.detection.confidence}%
                    </Typography>
                    {message.detection.reasoning && (
                      <>
                        <Typography
                          variant="body2"
                          sx={{
                            fontWeight: "600",
                            mt: 1
                          }}>
                          {t('details.reasoning')}:
                        </Typography>
                        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                          {message.detection.reasoning}
                        </Typography>
                      </>
                    )}
                  </Alert>
                </Box>
              )}
            </Stack>
          </Collapse>
        </Box>
      </Paper>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Blurred Content Sub-component                                       */
/* ------------------------------------------------------------------ */

interface BlurredContentProps {
  isBlurred: boolean;
  onReveal: () => void;
  onHide: () => void;
  label: string;
  hideLabel: string;
  children: React.ReactNode;
}

function BlurredContent({
  isBlurred,
  onReveal,
  onHide,
  label,
  hideLabel,
  children,
}: BlurredContentProps) {
  return (
    <Box sx={{ position: 'relative' }}>
      <Box
        sx={{
          filter: isBlurred ? 'blur(6px)' : 'none',
          userSelect: isBlurred ? 'none' : 'auto',
          pointerEvents: isBlurred ? 'none' : 'auto',
          transition: 'filter 0.2s ease',
        }}
      >
        {children}
      </Box>
      {isBlurred && (
        <Box
          onClick={onReveal}
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: 'rgba(0, 0, 0, 0.06)',
            borderRadius: 1,
            cursor: 'pointer',
            transition: 'background-color 0.2s ease',
            '&:hover': {
              bgcolor: 'rgba(0, 0, 0, 0.12)',
            },
          }}
        >
          <Button
            variant="contained"
            size="small"
            sx={{
              textTransform: 'none',
              borderRadius: 2,
              fontWeight: 600,
              boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
            }}
          >
            {label}
          </Button>
        </Box>
      )}
      {!isBlurred && (
        <Box sx={{ mt: 0.5, display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            size="small"
            onClick={onHide}
            sx={{ textTransform: 'none', fontSize: '0.75rem', minWidth: 0, p: 0.5 }}
          >
            {hideLabel}
          </Button>
        </Box>
      )}
    </Box>
  );
}
