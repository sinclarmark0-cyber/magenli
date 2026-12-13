import { Card, CardHeader, CardContent, useTheme, Box } from '@mui/material';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Analytics } from '../../services/api';
import { designTokens } from '../../theme';

interface CategoryChartProps {
  data: Analytics['detectionsByCategory'];
}

// Severity color scale for harmful content: yellow → amber → orange → red
// as the detection count rises relative to the largest category
const severityTiers = [
  { maxRatio: 0.25, color: '#FACC15' }, // Yellow - low
  { maxRatio: 0.5, color: '#F59E0B' }, // Amber
  { maxRatio: 0.75, color: '#F97316' }, // Orange
  { maxRatio: 1, color: '#EF4444' }, // Red - high
];

const getSeverityTierIndex = (count: number, maxCount: number) => {
  if (maxCount <= 0) return 0;
  const ratio = count / maxCount;
  const index = severityTiers.findIndex(tier => ratio <= tier.maxRatio);
  return index === -1 ? severityTiers.length - 1 : index;
};

// Custom tooltip component
const CustomTooltip = ({ active, payload }: any) => {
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
        {payload[0].payload.name}
      </Box>
      {payload.map((entry: any, index: number) => (
        <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: '0.75rem' }}>
          <Box
            sx={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: entry.color,
            }}
          />
          <span>{entry.name}:</span>
          <span style={{ fontWeight: 600 }}>{entry.value}</span>
        </Box>
      ))}
    </Box>
  );
};

export function CategoryChart({ data }: CategoryChartProps) {
  const { t } = useTranslation('analytics');
  const theme = useTheme();

  const chartData = data.map(item => ({
    name: t(`categoryChart.categories.${item.category}`),
    count: item.count,
    avgConfidence: item.averageConfidence,
  }));

  const maxCount = Math.max(0, ...chartData.map(item => item.count));

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.4 }}
    >
      <Card>
        <CardHeader title={t('categoryChart.title')} subheader={t('categoryChart.subtitle')} />
        <CardContent>
          {/* SVG Gradients for bars */}
          <svg width="0" height="0">
            <defs>
              {severityTiers.map((tier, index) => (
                <linearGradient key={index} id={`severityGradient${index}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={tier.color} stopOpacity="1" />
                  <stop offset="100%" stopColor={tier.color} stopOpacity="0.6" />
                </linearGradient>
              ))}
              <linearGradient id="confidenceGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#94A3B8" stopOpacity="1" />
                <stop offset="100%" stopColor="#64748B" stopOpacity="0.6" />
              </linearGradient>
            </defs>
          </svg>

          <ResponsiveContainer width="100%" height={320}>
            <BarChart
              data={chartData}
              margin={{ top: 20, right: 20, left: 0, bottom: 60 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.05)" vertical={false} />
              <XAxis
                dataKey="name"
                angle={-45}
                textAnchor="end"
                height={100}
                style={{ fontSize: '11px', fontWeight: 500 }}
                stroke={theme.palette.text.secondary}
              />
              <YAxis
                stroke={theme.palette.text.secondary}
                style={{ fontSize: '12px' }}
              />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(100, 116, 139, 0.08)' }} />
              <Legend
                wrapperStyle={{ paddingTop: '20px', fontSize: '13px' }}
                iconType="circle"
              />
              <Bar
                dataKey="count"
                name={t('categoryChart.totalDetections')}
                fill={`url(#severityGradient${severityTiers.length - 1})`}
                radius={[8, 8, 0, 0]}
                animationDuration={800}
                animationBegin={0}
              >
                {chartData.map((entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={`url(#severityGradient${getSeverityTierIndex(entry.count, maxCount)})`}
                  />
                ))}
              </Bar>
              <Bar
                dataKey="avgConfidence"
                name={t('categoryChart.avgConfidence')}
                fill="url(#confidenceGradient)"
                radius={[8, 8, 0, 0]}
                animationDuration={800}
                animationBegin={200}
              />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </motion.div>
  );
}

