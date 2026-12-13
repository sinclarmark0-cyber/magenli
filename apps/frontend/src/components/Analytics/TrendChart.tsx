import { Card, CardHeader, CardContent, useTheme, Box } from '@mui/material';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Area,
  ComposedChart,
} from 'recharts';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Analytics } from '../../services/api';
import { designTokens } from '../../theme';

interface TrendChartProps {
  data: Analytics['detectionTrend'];
}

// Custom tooltip for trend chart
const CustomTrendTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload || !payload.length) return null;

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
      <Box sx={{ fontWeight: 600, mb: 0.5, fontSize: '0.875rem' }}>
        {label}
      </Box>
      {payload.map((entry: any, index: number) => (
        <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: '0.75rem' }}>
          <Box
            sx={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: entry.stroke,
            }}
          />
          <span>{entry.name}:</span>
          <span style={{ fontWeight: 600 }}>{entry.value}</span>
        </Box>
      ))}
    </Box>
  );
};

export function TrendChart({ data }: TrendChartProps) {
  const { t, i18n } = useTranslation('analytics');
  const theme = useTheme();

  const chartData = data.map(item => ({
    date: new Date(item.date).toLocaleDateString(i18n.language, {
      month: 'short',
      day: 'numeric',
    }),
    count: Number(item.count),
    avgConfidence: item.avgConfidence,
  }));

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.5 }}
    >
      <Card>
        <CardHeader title={t('trendChart.title')} subheader={t('trendChart.subtitle')} />
        <CardContent>
          {/* SVG Gradients for lines */}
          <svg width="0" height="0">
            <defs>
              <linearGradient id="detectionGradient" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#34D399" />
              </linearGradient>
              <linearGradient id="confidenceGradient" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#84CC16" />
                <stop offset="100%" stopColor="#22C55E" />
              </linearGradient>
              <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10B981" stopOpacity={0.2} />
                <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
              </linearGradient>
            </defs>
          </svg>

          <ResponsiveContainer width="100%" height={320}>
            <ComposedChart
              data={chartData}
              margin={{ top: 20, right: 20, left: 0, bottom: 20 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.05)" vertical={false} />
              <XAxis
                dataKey="date"
                style={{ fontSize: '11px', fontWeight: 500 }}
                stroke={theme.palette.text.secondary}
                angle={-20}
                textAnchor="end"
                height={60}
              />
              <YAxis
                stroke={theme.palette.text.secondary}
                style={{ fontSize: '12px' }}
              />
              <Tooltip content={<CustomTrendTooltip />} />
              <Legend
                wrapperStyle={{ paddingTop: '20px', fontSize: '13px' }}
                iconType="circle"
              />

              {/* Area gradient under the detection line */}
              <Area
                type="natural"
                dataKey="count"
                fill="url(#areaGradient)"
                stroke="none"
                animationDuration={1000}
                isAnimationActive={true}
              />

              {/* Detection count line */}
              <Line
                type="natural"
                dataKey="count"
                stroke="url(#detectionGradient)"
                strokeWidth={3}
                name={t('trendChart.detections')}
                dot={{
                  r: 4,
                  fill: '#10B981',
                  strokeWidth: 2,
                  stroke: '#fff',
                }}
                activeDot={{
                  r: 6,
                  fill: '#10B981',
                  strokeWidth: 2,
                  stroke: '#fff',
                }}
                animationDuration={1000}
                animationBegin={0}
              />

              {/* Confidence line */}
              <Line
                type="natural"
                dataKey="avgConfidence"
                stroke="url(#confidenceGradient)"
                strokeWidth={3}
                name={t('trendChart.avgConfidence')}
                dot={{
                  r: 4,
                  fill: '#84CC16',
                  strokeWidth: 2,
                  stroke: '#fff',
                }}
                activeDot={{
                  r: 6,
                  fill: '#84CC16',
                  strokeWidth: 2,
                  stroke: '#fff',
                }}
                animationDuration={1000}
                animationBegin={200}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </motion.div>
  );
}

