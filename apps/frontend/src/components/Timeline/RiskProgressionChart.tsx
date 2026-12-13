import { useState } from 'react';
import {
  Card,
  CardHeader,
  CardContent,
  Box,
  useTheme,
  ToggleButtonGroup,
  ToggleButton,
  IconButton,
  Tooltip,
  Typography,
  Skeleton,
} from '@mui/material';
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import TrendingFlatIcon from '@mui/icons-material/TrendingFlat';
import { timelineApi, RiskProgressionPoint, TimelineRange } from '../../services/api';
import { designTokens } from '../../theme';
import { useAccountStore } from '../../store/accountStore';

interface RiskProgressionChartProps {
  chatId: string;
  compact?: boolean;
  onExpand?: () => void;
  highlightDate?: string;
  initialRange?: TimelineRange;
}

const getRiskColor = (score: number): string => {
  if (score < 30) return designTokens.colors.success.main;
  if (score < 60) return designTokens.colors.warning.main;
  if (score < 80) return '#F97316'; // Orange
  return designTokens.colors.error.main;
};

const getTrendIcon = (trend: 'increasing' | 'decreasing' | 'stable') => {
  switch (trend) {
    case 'increasing':
      return <TrendingUpIcon sx={{ color: designTokens.colors.error.main }} />;
    case 'decreasing':
      return <TrendingDownIcon sx={{ color: designTokens.colors.success.main }} />;
    default:
      return <TrendingFlatIcon sx={{ color: designTokens.colors.warning.main }} />;
  }
};

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: RiskProgressionPoint;
    dataKey: string;
    value: number;
    color: string;
  }>;
  label?: string;
}

const CustomTooltip = ({ active, payload, label }: CustomTooltipProps) => {
  const { t, i18n } = useTranslation('timeline');

  if (!active || !payload || !payload.length) return null;

  const data = payload[0].payload;
  const riskColor = getRiskColor(data.riskScore);

  return (
    <Box
      sx={{
        background: 'rgba(255, 255, 255, 0.98)',
        border: '1px solid rgba(0, 0, 0, 0.1)',
        borderRadius: 2,
        p: 1.5,
        boxShadow: designTokens.shadows.level2,
        minWidth: 160,
      }}
    >
      <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
        {new Date(label || '').toLocaleDateString(i18n.language, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })}
      </Typography>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
        <Box
          sx={{
            width: 10,
            height: 10,
            borderRadius: '50%',
            backgroundColor: riskColor,
          }}
        />
        <Typography variant="body2">
          {t('riskChart.riskScore')}: <strong>{data.riskScore.toFixed(1)}</strong>
        </Typography>
      </Box>

      {data.sentiment !== null && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
          <Box
            sx={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              backgroundColor: designTokens.colors.accent.main,
            }}
          />
          <Typography variant="body2">
            {t('riskChart.sentiment')}: <strong>{(data.sentiment * 100).toFixed(0)}%</strong>
          </Typography>
        </Box>
      )}

      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
        {data.hasAlert && (
          <Typography
            variant="caption"
            sx={{
              px: 1,
              py: 0.25,
              borderRadius: 1,
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              color: designTokens.colors.error.main,
            }}
          >
            {t('riskChart.alertDetected')}
          </Typography>
        )}
        {data.hasDetection && (
          <Typography
            variant="caption"
            sx={{
              px: 1,
              py: 0.25,
              borderRadius: 1,
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              color: designTokens.colors.warning.dark,
            }}
          >
            {t('riskChart.detectionFound')}
          </Typography>
        )}
      </Box>
    </Box>
  );
};

export function RiskProgressionChart({
  chatId,
  compact = false,
  onExpand,
  highlightDate,
  initialRange = '30d',
}: RiskProgressionChartProps) {
  const { t, i18n } = useTranslation('timeline');
  const theme = useTheme();
  const { selectedAccountId } = useAccountStore();
  const [range, setRange] = useState<TimelineRange>(initialRange);

  const { data, isLoading, error } = useQuery({
    queryKey: ['riskProgression', selectedAccountId, chatId, range],
    queryFn: () => timelineApi.getRiskProgression(chatId, range),
    enabled: !!selectedAccountId && !!chatId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  const handleRangeChange = (
    _event: React.MouseEvent<HTMLElement>,
    newRange: TimelineRange | null,
  ) => {
    if (newRange) {
      setRange(newRange);
    }
  };

  const chartHeight = compact ? 180 : 320;

  const chartData = (data || []).map((point) => ({
    ...point,
    date: point.date,
    displayDate: new Date(point.date).toLocaleDateString(i18n.language, {
      month: 'short',
      day: 'numeric',
    }),
    sentimentPercent: point.sentiment !== null ? point.sentiment * 100 : null,
  }));

  // Calculate trend from data
  const calculateTrend = (): { trend: 'increasing' | 'decreasing' | 'stable'; change: number } => {
    if (!chartData || chartData.length < 2) {
      return { trend: 'stable', change: 0 };
    }
    const midpoint = Math.floor(chartData.length / 2);
    const firstHalf = chartData.slice(0, midpoint);
    const secondHalf = chartData.slice(midpoint);

    const firstAvg =
      firstHalf.reduce((sum, d) => sum + d.riskScore, 0) / firstHalf.length;
    const secondAvg =
      secondHalf.reduce((sum, d) => sum + d.riskScore, 0) / secondHalf.length;

    const change = secondAvg - firstAvg;
    let trend: 'increasing' | 'decreasing' | 'stable' = 'stable';
    if (change > 5) trend = 'increasing';
    else if (change < -5) trend = 'decreasing';

    return { trend, change };
  };

  const { trend, change } = calculateTrend();
  const currentRiskScore = chartData.length > 0 ? chartData[chartData.length - 1].riskScore : 0;

  if (isLoading) {
    return (
      <Card
        sx={{
          height: compact ? 'auto' : '100%',
          ...(compact && { maxWidth: '100%', overflow: 'hidden' }),
        }}
      >
        {!compact && (
          <CardHeader
            title={<Skeleton width={150} />}
            action={<Skeleton width={120} height={32} />}
          />
        )}
        <CardContent>
          <Skeleton variant="rectangular" height={chartHeight} />
        </CardContent>
      </Card>
    );
  }

  if (error || !data) {
    return (
      <Card
        sx={{
          height: compact ? 'auto' : '100%',
          ...(compact && { maxWidth: '100%', overflow: 'hidden' }),
        }}
      >
        <CardContent>
          <Typography color="error">{t('riskChart.error')}</Typography>
        </CardContent>
      </Card>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <Card
        sx={{
          height: compact ? 'auto' : '100%',
          ...(compact && { maxWidth: '100%', overflow: 'hidden' }),
        }}
      >
        {!compact && (
          <CardHeader
            title={t('riskChart.title')}
            subheader={t('riskChart.subtitle')}
            action={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <ToggleButtonGroup
                  value={range}
                  exclusive
                  onChange={handleRangeChange}
                  size="small"
                >
                  <ToggleButton value="7d">7d</ToggleButton>
                  <ToggleButton value="30d">30d</ToggleButton>
                  <ToggleButton value="90d">90d</ToggleButton>
                </ToggleButtonGroup>
                {onExpand && (
                  <Tooltip title={t('riskChart.expand')}>
                    <IconButton onClick={onExpand} size="small">
                      <OpenInFullIcon />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            }
          />
        )}

        <CardContent sx={{ pt: compact ? 1 : 2 }}>
          {/* Compact header with trend indicator */}
          {compact && (
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                mb: 1,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography variant="subtitle2" sx={{
                  color: "text.secondary"
                }}>
                  {t('riskChart.riskScore')}
                </Typography>
                <Typography
                  variant="h6"
                  sx={{
                    fontWeight: 700,
                    color: getRiskColor(currentRiskScore),
                  }}
                >
                  {currentRiskScore.toFixed(0)}
                </Typography>
                {getTrendIcon(trend)}
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <ToggleButtonGroup
                  value={range}
                  exclusive
                  onChange={handleRangeChange}
                  size="small"
                  sx={{ '& .MuiToggleButton-root': { py: 0.25, px: 1 } }}
                >
                  <ToggleButton value="7d">7d</ToggleButton>
                  <ToggleButton value="30d">30d</ToggleButton>
                </ToggleButtonGroup>
                {onExpand && (
                  <IconButton onClick={onExpand} size="small">
                    <OpenInFullIcon fontSize="small" />
                  </IconButton>
                )}
              </Box>
            </Box>
          )}

          {/* SVG Gradients */}
          <svg width="0" height="0">
            <defs>
              <linearGradient id="riskGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={designTokens.colors.error.main} stopOpacity={0.3} />
                <stop offset="50%" stopColor={designTokens.colors.warning.main} stopOpacity={0.15} />
                <stop offset="95%" stopColor={designTokens.colors.success.main} stopOpacity={0.05} />
              </linearGradient>
              <linearGradient id="riskLineGradient" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={designTokens.colors.error.main} />
                <stop offset="50%" stopColor={designTokens.colors.warning.main} />
                <stop offset="100%" stopColor={designTokens.colors.success.main} />
              </linearGradient>
              <linearGradient id="sentimentGradient" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={designTokens.colors.accent.main} />
                <stop offset="100%" stopColor={designTokens.colors.accent.light} />
              </linearGradient>
            </defs>
          </svg>

          <Box
            sx={{
              width: '100%',
              maxWidth: '100%',
              minWidth: 0,
              ...(compact && { overflow: 'hidden' }),
            }}
          >
            <ResponsiveContainer width="100%" height={chartHeight}>
            <ComposedChart
              data={chartData}
              margin={{
                top: 10,
                right: compact ? 8 : 20,
                left: compact ? 4 : 0,
                bottom: compact ? 10 : 20,
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.05)" vertical={false} />

              <XAxis
                dataKey="displayDate"
                style={{ fontSize: compact ? '10px' : '11px', fontWeight: 500 }}
                stroke={theme.palette.text.secondary}
                angle={compact ? 0 : -20}
                textAnchor={compact ? 'middle' : 'end'}
                height={compact ? 30 : 50}
                interval={compact ? 'preserveStartEnd' : 0}
              />

              <YAxis
                domain={[0, 100]}
                style={{ fontSize: compact ? '10px' : '12px' }}
                stroke={theme.palette.text.secondary}
                hide={compact}
              />

              <RechartsTooltip content={<CustomTooltip />} />

              {/* Risk threshold reference lines */}
              {!compact && (
                <>
                  <ReferenceLine y={30} stroke={designTokens.colors.success.main} strokeDasharray="5 5" strokeOpacity={0.5} />
                  <ReferenceLine y={60} stroke={designTokens.colors.warning.main} strokeDasharray="5 5" strokeOpacity={0.5} />
                  <ReferenceLine y={80} stroke={designTokens.colors.error.main} strokeDasharray="5 5" strokeOpacity={0.5} />
                </>
              )}

              {/* Highlight date reference line */}
              {highlightDate && (
                <ReferenceLine
                  x={new Date(highlightDate).toLocaleDateString(i18n.language, {
                    month: 'short',
                    day: 'numeric',
                  })}
                  stroke={designTokens.colors.error.main}
                  strokeWidth={2}
                  strokeDasharray="3 3"
                />
              )}

              {/* Risk score area */}
              <Area
                type="monotone"
                dataKey="riskScore"
                fill="url(#riskGradient)"
                stroke="none"
                animationDuration={compact ? 500 : 800}
              />

              {/* Risk score line */}
              <Line
                type="monotone"
                dataKey="riskScore"
                stroke={designTokens.colors.error.main}
                strokeWidth={compact ? 2 : 3}
                dot={
                  compact
                    ? false
                    : {
                        r: 3,
                        fill: designTokens.colors.error.main,
                        strokeWidth: 2,
                        stroke: '#fff',
                      }
                }
                activeDot={{
                  r: 5,
                  fill: designTokens.colors.error.main,
                  strokeWidth: 2,
                  stroke: '#fff',
                }}
                animationDuration={compact ? 500 : 800}
              />

              {/* Sentiment line (only in non-compact mode) */}
              {!compact && (
                <Line
                  type="monotone"
                  dataKey="sentimentPercent"
                  stroke="url(#sentimentGradient)"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                  activeDot={{
                    r: 4,
                    fill: designTokens.colors.accent.main,
                    strokeWidth: 2,
                    stroke: '#fff',
                  }}
                  animationDuration={800}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
          </Box>

          {/* Trend summary (compact mode only) */}
          {compact && change !== 0 && (
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                display: 'block',
                textAlign: 'center',
                mt: 0.5
              }}>
              {change > 0 ? '+' : ''}
              {change.toFixed(1)} {t('riskChart.vsLastPeriod')}
            </Typography>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

export default RiskProgressionChart;
