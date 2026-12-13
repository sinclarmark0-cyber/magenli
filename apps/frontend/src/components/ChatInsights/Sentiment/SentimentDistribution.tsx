import { Box, Typography } from '@mui/material';
import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from 'recharts';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { designTokens } from '../../../theme';

interface SentimentDistributionProps {
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  height?: number;
  showLegend?: boolean;
}

const COLORS = {
  positive: designTokens.colors.success.main,
  neutral: designTokens.colors.warning.main,
  negative: designTokens.colors.error.main,
};

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ name: string; value: number; payload: { percentage: number } }>;
}

function CustomTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || !payload.length) return null;

  const data = payload[0];
  return (
    <Box
      sx={{
        background: 'rgba(255, 255, 255, 0.98)',
        border: '1px solid rgba(0, 0, 0, 0.1)',
        borderRadius: 2,
        p: 1.5,
        boxShadow: designTokens.shadows.level2,
      }}
    >
      <Typography variant="body2" sx={{
        fontWeight: 600
      }}>
        {data.name}
      </Typography>
      <Typography variant="caption" sx={{
        color: "text.secondary"
      }}>
        {data.value} ({data.payload.percentage}%)
      </Typography>
    </Box>
  );
}

/**
 * Pie chart showing distribution of positive/neutral/negative sentiment messages.
 */
export function SentimentDistribution({
  positiveCount = 0,
  neutralCount = 0,
  negativeCount = 0,
  height = 180,
  showLegend = true,
}: SentimentDistributionProps) {
  const { t } = useTranslation('chatInsights');

  const total = positiveCount + neutralCount + negativeCount;

  if (total === 0) {
    return (
      <Box
        sx={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Typography variant="body2" sx={{
          color: "text.secondary"
        }}>
          {t('noSentimentData')}
        </Typography>
      </Box>
    );
  }

  const data = [
    {
      name: t('sentiment.positive'),
      value: positiveCount,
      color: COLORS.positive,
      percentage: Math.round((positiveCount / total) * 100),
    },
    {
      name: t('sentiment.neutral'),
      value: neutralCount,
      color: COLORS.neutral,
      percentage: Math.round((neutralCount / total) * 100),
    },
    {
      name: t('sentiment.negative'),
      value: negativeCount,
      color: COLORS.negative,
      percentage: Math.round((negativeCount / total) * 100),
    },
  ].filter(item => item.value > 0);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.4 }}
    >
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            innerRadius={height * 0.25}
            outerRadius={height * 0.4}
            paddingAngle={2}
            dataKey="value"
            animationDuration={800}
            animationBegin={0}
          >
            {data.map((entry, index) => (
              <Cell
                key={`cell-${index}`}
                fill={entry.color}
                stroke="white"
                strokeWidth={2}
              />
            ))}
          </Pie>
          <Tooltip content={<CustomTooltip />} />
          {showLegend && (
            <Legend
              verticalAlign="bottom"
              height={36}
              formatter={(value: string) => (
                <span style={{ fontSize: '0.75rem', color: '#6B7280' }}>
                  {value}
                </span>
              )}
            />
          )}
        </PieChart>
      </ResponsiveContainer>
    </motion.div>
  );
}
