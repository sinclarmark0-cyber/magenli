import { useState } from 'react';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Skeleton,
  Alert,
  Chip,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Divider,
  Tabs,
  Tab,
  IconButton,
  Tooltip,
} from '@mui/material';
import {
  SentimentSatisfied,
  TrendingUp,
  TrendingFlat,
  TrendingDown,
  Refresh as RefreshIcon,
  Topic as TopicIcon,
  People as PeopleIcon,
  MoodOutlined,
  InsightsOutlined,
} from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { userInsightsApi } from '../../services/api';
import type { UserInsights } from '../../services/api';
import { useAccountStore } from '../../store/accountStore';
import { designTokens } from '../../theme';

// ─── Tab Panel ───────────────────────────────────────────
interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function InsightsTabPanel({ children, value, index }: TabPanelProps) {
  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      id={`insights-tabpanel-${index}`}
      aria-labelledby={`insights-tab-${index}`}
    >
      {value === index && (
        <Box
          sx={{
            pt: 2,
            maxHeight: { xs: 340, sm: 360, md: 380 },
            overflowY: 'auto',
            // Subtle scrollbar styling
            '&::-webkit-scrollbar': { width: 6 },
            '&::-webkit-scrollbar-track': { background: 'transparent' },
            '&::-webkit-scrollbar-thumb': {
              background: 'divider',
              borderRadius: 3,
            },
          }}
        >
          {children}
        </Box>
      )}
    </div>
  );
}

// ─── Loading Skeleton ────────────────────────────────────
function UserInsightsLoading() {
  const { t } = useTranslation('dashboard');

  return (
    <Card sx={{ overflow: 'visible' }}>
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          px: { xs: 2, sm: 3 },
          pt: { xs: 2, sm: 2.5 },
          pb: 0,
          gap: 1.5,
        }}
      >
        <Skeleton variant="circular" width={36} height={36} />
        <Box sx={{ flex: 1 }}>
          <Skeleton variant="text" width="55%" height={24} />
          <Skeleton variant="text" width="30%" height={16} />
        </Box>
      </Box>

      {/* Tabs row */}
      <Box
        sx={{
          display: 'flex',
          gap: 1,
          px: { xs: 2, sm: 3 },
          pt: 2,
          pb: 1,
        }}
      >
        {[0, 1, 2, 3].map((i) => (
          <Skeleton
            key={i}
            variant="rectangular"
            width={84}
            height={32}
            sx={{ borderRadius: `${designTokens.borderRadius.small}px` }}
          />
        ))}
      </Box>
      <Divider />

      {/* Content area */}
      <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2, pb: 0 }}>
        <Skeleton
          variant="rectangular"
          height={56}
          sx={{ mb: 1.5, borderRadius: `${designTokens.borderRadius.small}px` }}
        />
        <Skeleton
          variant="rectangular"
          height={80}
          sx={{ mb: 1.5, borderRadius: `${designTokens.borderRadius.small}px` }}
        />
        <Skeleton
          variant="rectangular"
          height={48}
          sx={{ mb: 1.5, borderRadius: `${designTokens.borderRadius.small}px`, width: '85%' }}
        />
        <Skeleton
          variant="rectangular"
          height={48}
          sx={{ borderRadius: `${designTokens.borderRadius.small}px`, width: '70%' }}
        />
      </Box>

      {/* Descriptive footer */}
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 0.5,
          px: { xs: 2, sm: 3 },
          py: { xs: 2, sm: 2.5 },
        }}
      >
        <LinearProgress
          sx={{
            width: 200,
            mb: 1,
            borderRadius: `${designTokens.borderRadius.small}px`,
          }}
        />
        <Typography variant="body2" align="center" sx={{
          color: "text.secondary"
        }}>
          {t('userInsights.loading.title')}
        </Typography>
        <Typography variant="caption" align="center" sx={{
          color: "text.secondary"
        }}>
          {t('userInsights.loading.hint')}
        </Typography>
      </Box>
    </Card>
  );
}

// ─── Mood Tab Content ────────────────────────────────────
interface MoodTabProps {
  mood: UserInsights['mood'];
}

function MoodTab({ mood }: MoodTabProps) {
  const { t } = useTranslation('dashboard');

  const getEmoji = () => {
    switch (mood.primary) {
      case 'positive':
        return '😊';
      case 'negative':
        return '😞';
      case 'mixed':
        return '🙂';
      default:
        return '😐';
    }
  };

  const getMoodColor = () => {
    switch (mood.primary) {
      case 'positive':
        return 'success.main';
      case 'negative':
        return 'error.main';
      default:
        return 'warning.main';
    }
  };

  const getTrendIcon = () => {
    switch (mood.trend) {
      case 'improving':
        return <TrendingUp fontSize="small" />;
      case 'declining':
        return <TrendingDown fontSize="small" />;
      default:
        return <TrendingFlat fontSize="small" />;
    }
  };

  return (
    <Box sx={{ px: { xs: 0.5, sm: 1 } }}>
      {/* Mood summary row */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: { xs: 2, sm: 3 },
          mb: 3,
        }}
      >
        <Box
          sx={{
            width: { xs: 56, sm: 64 },
            height: { xs: 56, sm: 64 },
            borderRadius: '50%',
            backgroundColor: `${getMoodColor()}15`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: { xs: '1.75rem', sm: '2rem' },
            flexShrink: 0,
          }}
        >
          {getEmoji()}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            variant="h6"
            sx={{
              fontWeight: 700,
              fontSize: { xs: '1.1rem', sm: '1.25rem' }
            }}>
            {t(`userInsights.mood.primary.${mood.primary}`)}
          </Typography>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              color:
                mood.trend === 'improving'
                  ? 'success.main'
                  : mood.trend === 'declining'
                    ? 'error.main'
                    : 'text.secondary',
              mt: 0.25,
            }}
          >
            {getTrendIcon()}
            <Typography variant="body2">
              {t(`userInsights.mood.trend.${mood.trend}`)}
            </Typography>
          </Box>
        </Box>
        <Box sx={{ textAlign: 'center', flexShrink: 0 }}>
          <Typography variant="h5" color={getMoodColor()} sx={{
            fontWeight: 700
          }}>
            {mood.score > 0 ? '+' : ''}
            {mood.score}
          </Typography>
          <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>
            {t('userInsights.mood.scoreLabel')}
          </Typography>
        </Box>
      </Box>

      {/* Score bar */}
      <LinearProgress
        value={Math.min(100, Math.max(0, 50 + mood.score / 2))}
        variant="determinate"
        sx={{
          height: 10,
          borderRadius: 5,
          backgroundColor: 'action.hover',
          '& .MuiLinearProgress-bar': {
            borderRadius: 5,
            bgcolor: getMoodColor(),
          },
        }}
      />
    </Box>
  );
}

// ─── Topics Tab Content ──────────────────────────────────
interface TopicsTabProps {
  topics: UserInsights['topics'];
}

function TopicsTab({ topics }: TopicsTabProps) {
  const { t } = useTranslation('dashboard');

  if (topics.length === 0) {
    return (
      <Box
        sx={{
          py: 4,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 2,
        }}
      >
        <TopicIcon sx={{ fontSize: 40, color: 'text.disabled' }} />
        <Typography variant="body2" sx={{
          color: "text.secondary"
        }}>
          {t('userInsights.topics.empty')}
        </Typography>
      </Box>
    );
  }

  return (
    <List sx={{ py: 0 }}>
      {topics.map((topic) => (
        <ListItem
          key={topic.name}
          sx={{
            px: { xs: 1, sm: 2 },
            py: 1.5,
            borderRadius: `${designTokens.borderRadius.small}px`,
            transition: `all ${designTokens.transitions.quick} ease-out`,
            '&:hover': { bgcolor: 'action.hover' },
          }}
        >
          <ListItemText
            primary={
              <Typography variant="body2" sx={{
                fontWeight: 500
              }}>
                {topic.name}
              </Typography>
            }
            secondary={
              <Typography variant="caption" sx={{
                color: "text.secondary"
              }}>
                {t('userInsights.topics.messageCount', { count: topic.messageCount })}
              </Typography>
            }
          />
          <Chip
            label={topic.messageCount}
            size="small"
            sx={{
              bgcolor: 'secondary.50',
              color: 'secondary.dark',
              fontWeight: 500,
              minWidth: 40,
            }}
          />
        </ListItem>
      ))}
    </List>
  );
}

// ─── Sentiment Tab Content ───────────────────────────────
interface SentimentTabProps {
  sentiment: UserInsights['sentiment'];
}

function SentimentTab({ sentiment }: SentimentTabProps) {
  const { t } = useTranslation('dashboard');

  const bars = [
    { label: 'positive', value: sentiment.distribution.positive, color: 'success.main', count: sentiment.positiveCount },
    { label: 'neutral', value: sentiment.distribution.neutral, color: 'warning.main', count: sentiment.neutralCount },
    { label: 'negative', value: sentiment.distribution.negative, color: 'error.main', count: sentiment.negativeCount },
  ];

  return (
    <Box sx={{ px: { xs: 0.5, sm: 1 } }}>
      {/* Distribution bars */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mb: 3 }}>
        {bars.map((item) => (
          <Box key={item.label}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                {t(`userInsights.sentiment.${item.label}`)}
              </Typography>
              <Typography variant="body2" sx={{
                fontWeight: 500
              }}>
                {item.value.toFixed(1)}%
              </Typography>
            </Box>
            <LinearProgress
              value={item.value}
              variant="determinate"
              sx={{
                height: 8,
                borderRadius: 4,
                backgroundColor: 'action.hover',
                '& .MuiLinearProgress-bar': {
                  borderRadius: 4,
                  bgcolor: item.color,
                },
              }}
            />
          </Box>
        ))}
      </Box>

      <Divider />

      {/* Count summary */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-around',
          mt: 2.5,
        }}
      >
        {bars.map((item) => (
          <Box key={item.label} sx={{ textAlign: 'center' }}>
            <Typography
              variant="h6"
              sx={{
                fontWeight: 600,
                color: item.color
              }}>
              {item.count}
            </Typography>
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>
              {t(`userInsights.sentiment.${item.label}`)}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

// ─── Activity Tab Content (Message Balance) ──────────────
interface ActivityTabProps {
  interactionPatterns: UserInsights['interactionPatterns'];
}

function ActivityTab({ interactionPatterns }: ActivityTabProps) {
  const { t } = useTranslation('dashboard');
  const { messageBalance } = interactionPatterns;

  return (
    <Box sx={{ px: { xs: 0.5, sm: 1 } }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {/* Your Messages */}
        <Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              {t('userInsights.messageBalance.yourMessages')}
            </Typography>
            <Typography variant="body1" sx={{
              fontWeight: 500
            }}>
              {messageBalance.userPercentage.toFixed(1)}%
            </Typography>
          </Box>
          <LinearProgress
            value={messageBalance.userPercentage}
            variant="determinate"
            sx={{
              height: 12,
              borderRadius: 6,
              backgroundColor: 'action.hover',
              '& .MuiLinearProgress-bar': {
                borderRadius: 6,
                bgcolor: 'primary.main',
              },
            }}
          />
        </Box>

        {/* Contact Messages */}
        <Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              {t('userInsights.messageBalance.contactMessages')}
            </Typography>
            <Typography variant="body1" sx={{
              fontWeight: 600
            }}>
              {messageBalance.contactPercentage.toFixed(1)}%
            </Typography>
          </Box>
          <LinearProgress
            value={messageBalance.contactPercentage}
            variant="determinate"
            sx={{
              height: 12,
              borderRadius: 6,
              backgroundColor: 'action.hover',
              '& .MuiLinearProgress-bar': {
                borderRadius: 6,
                bgcolor: 'secondary.main',
              },
            }}
          />
        </Box>
      </Box>

      {/* Visual ratio */}
      <Box
        sx={{
          mt: 3,
          display: 'flex',
          borderRadius: `${designTokens.borderRadius.small}px`,
          overflow: 'hidden',
          height: 8,
        }}
      >
        <Box
          sx={{
            width: `${messageBalance.userPercentage}%`,
            bgcolor: 'primary.main',
          }}
        />
        <Box
          sx={{
            width: `${messageBalance.contactPercentage}%`,
            bgcolor: 'secondary.main',
          }}
        />
      </Box>
    </Box>
  );
}

// ─── Main Component ──────────────────────────────────────
export function UserInsights() {
  const { t } = useTranslation('dashboard');
  const { selectedAccountId } = useAccountStore();
  const [activeTab, setActiveTab] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['user-insights', selectedAccountId],
    queryFn: () => userInsightsApi.getUserInsights(),
    enabled: !!selectedAccountId,
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 60,
    refetchOnWindowFocus: false,
  });

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refetch();
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  if (!selectedAccountId) {
    return null;
  }

  if (isLoading) {
    return <UserInsightsLoading />;
  }

  if (error) {
    return (
      <Alert severity="error" sx={{ mb: 3 }}>
        {t('userInsights.error')}
      </Alert>
    );
  }

  if (!data) {
    return null;
  }

  const tabs = [
    { label: t('userInsights.tabs.mood'), icon: <MoodOutlined /> },
    { label: t('userInsights.tabs.sentiment'), icon: <SentimentSatisfied /> },
    { label: t('userInsights.tabs.topics'), icon: <TopicIcon /> },
    { label: t('userInsights.tabs.activity'), icon: <PeopleIcon /> },
  ];

  return (
    <Card
      sx={{
        overflow: 'visible',
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: { xs: 2, sm: 3 },
          pt: { xs: 2, sm: 2.5 },
          pb: 0,
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              backgroundColor: 'accent.50',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'accent.main',
            }}
          >
            <InsightsOutlined fontSize="small" />
          </Box>
            <Box>
              <Typography
                variant="h6"
                sx={{
                  fontWeight: 600,
                  fontSize: { xs: '1rem', sm: '1.15rem' },
                  lineHeight: 1.3
                }}>
                {t('userInsights.title')}
              </Typography>
              <Typography variant="caption" sx={{
                color: "text.secondary"
              }}>
                {t('userInsights.subtitle', { days: data.period.days })}
              </Typography>
            </Box>
          </Box>
          <Tooltip title={t('userInsights.refresh')}>
            <IconButton
              onClick={handleRefresh}
              disabled={isRefreshing}
              size="small"
              sx={{
                bgcolor: 'action.hover',
                '&:hover': { bgcolor: 'action.selected' },
              }}
            >
              <RefreshIcon
                fontSize="small"
                sx={{
                  transition: 'transform 0.4s ease',
                  ...(isRefreshing && {
                    animation: 'spin 1s linear infinite',
                    '@keyframes spin': {
                      '0%': { transform: 'rotate(0deg)' },
                      '100%': { transform: 'rotate(360deg)' },
                    },
                  }),
                }}
              />
            </IconButton>
          </Tooltip>
        </Box>

      {/* Tabs */}
      <Box sx={{ px: { xs: 0, sm: 1 } }}>
        <Tabs
          value={activeTab}
          onChange={(_, newValue) => setActiveTab(newValue)}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          sx={{
            minHeight: 44,
            mt: 1.5,
            '& .MuiTabs-indicator': {
              height: 3,
              borderRadius: '3px 3px 0 0',
              bgcolor: 'accent.main',
            },
            '& .MuiTab-root': {
              minHeight: 44,
              textTransform: 'none',
              fontWeight: 500,
              fontSize: { xs: '0.8rem', sm: '0.875rem' },
              px: { xs: 1.5, sm: 2 },
              minWidth: { xs: 'auto', sm: 90 },
              gap: 0.75,
              '&.Mui-selected': {
                fontWeight: 600,
                color: designTokens.colors.accent.dark,
              },
            },
            '& .MuiTab-iconWrapper': {
              fontSize: '1.1rem',
            },
          }}
        >
          {tabs.map((tab, i) => (
            <Tab
              key={i}
              icon={tab.icon}
              iconPosition="start"
              label={tab.label}
              id={`insights-tab-${i}`}
              aria-controls={`insights-tabpanel-${i}`}
            />
          ))}
        </Tabs>
      </Box>

      {/* Tab Panels */}
      <CardContent sx={{ px: { xs: 2, sm: 3 }, pt: 0, pb: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
        <InsightsTabPanel value={activeTab} index={0}>
          <MoodTab mood={data.mood} />
        </InsightsTabPanel>

        <InsightsTabPanel value={activeTab} index={1}>
          <SentimentTab sentiment={data.sentiment} />
        </InsightsTabPanel>

        <InsightsTabPanel value={activeTab} index={2}>
          <TopicsTab topics={data.topics} />
        </InsightsTabPanel>

        <InsightsTabPanel value={activeTab} index={3}>
          <ActivityTab interactionPatterns={data.interactionPatterns} />
        </InsightsTabPanel>
      </CardContent>
    </Card>
  );
}
