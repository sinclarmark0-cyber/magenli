import { Box, Typography, Divider } from '@mui/material';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { SentimentScore } from './SentimentScore';
import { SentimentTrendIndicator } from './SentimentTrendIndicator';
import { SentimentDistribution } from './SentimentDistribution';
import { SentimentCounts } from './SentimentCounts';

interface SentimentDashboardProps {
  sentimentScore: number;
  sentimentTrend?: string;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  chatId?: string;
  lastUpdated?: string;
  variant?: 'compact' | 'full';
}

/**
 * Comprehensive sentiment visualization dashboard combining all sentiment components.
 * Use 'compact' variant for cards, 'full' for detailed views/modals.
 */
export function SentimentDashboard({
  sentimentScore,
  sentimentTrend,
  positiveCount,
  neutralCount,
  negativeCount,
  chatId,
  lastUpdated,
  variant = 'full',
}: SentimentDashboardProps) {
  const { t } = useTranslation('chatInsights');

  const totalMessages = positiveCount + neutralCount + negativeCount;
  const hasData = totalMessages > 0;

  if (variant === 'compact') {
    return (
      <Box
        component={motion.div}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          flexWrap: 'wrap',
        }}
      >
        <SentimentScore score={sentimentScore} size="small" />
        {sentimentTrend && (
          <SentimentTrendIndicator trend={sentimentTrend} size="small" showLabel={false} />
        )}
        {hasData && (
          <SentimentCounts
            positiveCount={positiveCount}
            neutralCount={neutralCount}
            negativeCount={negativeCount}
            variant="compact"
          />
        )}
      </Box>
    );
  }

  return (
    <Box
      component={motion.div}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
    >
      {/* Header with chat info */}
      {(chatId || lastUpdated) && (
        <Box sx={{ mb: 3 }}>
          {chatId && (
            <Typography variant="h6" gutterBottom sx={{
              fontWeight: 600
            }}>
              {t('chat')}: {chatId}
            </Typography>
          )}
          {lastUpdated && (
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              {t('lastUpdated')}: {new Date(lastUpdated).toLocaleDateString()}
            </Typography>
          )}
        </Box>
      )}

      {/* Main score and trend section */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3,
          mb: 3,
          flexWrap: 'wrap',
        }}
      >
        <SentimentScore score={sentimentScore} size="large" showLabel />
        {sentimentTrend && (
          <SentimentTrendIndicator trend={sentimentTrend} size="medium" />
        )}
      </Box>

      {hasData && (
        <>
          <Divider sx={{ my: 3 }} />

          {/* Distribution visualization grid */}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: '1fr',
                sm: '1fr 1fr',
              },
              gap: 3,
              alignItems: 'start',
            }}
          >
            {/* Pie chart */}
            <Box>
              <Typography
                variant="subtitle2"
                gutterBottom
                sx={{
                  color: "text.secondary",
                  mb: 2
                }}>
                {t('sentimentDistribution')}
              </Typography>
              <SentimentDistribution
                positiveCount={positiveCount}
                neutralCount={neutralCount}
                negativeCount={negativeCount}
                height={200}
                showLegend
              />
            </Box>

            {/* Detailed counts with progress bars */}
            <Box>
              <Typography
                variant="subtitle2"
                gutterBottom
                sx={{
                  color: "text.secondary",
                  mb: 2
                }}>
                {t('sentiment.score')} ({t('messageCount', { count: totalMessages })})
              </Typography>
              <SentimentCounts
                positiveCount={positiveCount}
                neutralCount={neutralCount}
                negativeCount={negativeCount}
                variant="detailed"
              />
            </Box>
          </Box>
        </>
      )}

      {!hasData && (
        <Box
          sx={{
            textAlign: 'center',
            py: 4,
            color: 'text.secondary',
          }}
        >
          <Typography variant="body2">{t('noSentimentData')}</Typography>
        </Box>
      )}
    </Box>
  );
}
