import { Box, Typography, Skeleton, Chip } from '@mui/material';
import { Shield as ShieldIcon } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { behavioralAlertsApi } from '../../services/api';
import { AnimatedCard } from '../ui/AnimatedCard';
import { designTokens } from '../../theme';

interface AlertsSummaryCardProps {
  accountId: string;
}

export function AlertsSummaryCard({ accountId }: AlertsSummaryCardProps) {
  const { t } = useTranslation('behavioralAlerts');

  const { data: summary, isLoading } = useQuery({
    queryKey: ['behavioralAlertsSummary', accountId],
    queryFn: () => behavioralAlertsApi.getSummary(),
    enabled: !!accountId,
  });

  if (isLoading) {
    return (
      <AnimatedCard>
        <Box sx={{ px: 2, py: 1.5 }}>
          <Skeleton variant="rectangular" height={36} sx={{ borderRadius: 1 }} />
        </Box>
      </AnimatedCard>
    );
  }

  if (!summary || summary.totalActive === 0) {
    return null;
  }

  const severityItems = [
    { key: 'high', count: summary.bySeverity.high, color: designTokens.colors.error.main },
    { key: 'medium', count: summary.bySeverity.medium, color: designTokens.colors.warning.main },
    { key: 'low', count: summary.bySeverity.low, color: designTokens.colors.warning.light },
  ].filter((s) => s.count > 0);

  const contacts = summary.highestSeverityContact
    ? [summary.highestSeverityContact]
    : [];

  return (
    <AnimatedCard
      sx={{
        border: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Box
        sx={{
          px: 2,
          py: 1.5,
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          flexWrap: 'wrap',
          rowGap: 1,
        }}
      >
        {/* Icon + Title */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexShrink: 0 }}>
          <Box
            sx={{
              width: 32,
              height: 32,
              borderRadius: 1,
              backgroundColor: designTokens.colors.error.main,
              color: 'white',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ShieldIcon sx={{ fontSize: 18 }} />
          </Box>
          <Box>
            <Typography
              variant="subtitle2"
              sx={{
                fontWeight: 600,
                lineHeight: 1.3
              }}>
              {t('summary.title')}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                lineHeight: 1.3
              }}>
              {summary.totalActive} {t('summary.totalActive')}
            </Typography>
          </Box>
        </Box>

        {/* Severity & Risk info */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            flex: 1,
            flexWrap: 'wrap',
            rowGap: 0.5,
            minWidth: 0,
          }}
        >
          {/* Severity chips */}
          {severityItems.length > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', rowGap: 0.5 }}>
              <Typography
                variant="caption"
                sx={{
                  color: "text.secondary",
                  fontWeight: 500
                }}>
                {t('summary.bySeverity')}
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', rowGap: 0.5 }}>
                {severityItems.map((s) => (
                  <Chip
                    key={s.key}
                    size="small"
                    label={`${s.count} ${t(`severityLevels.${s.key}`)}`}
                    sx={{
                      height: 22,
                      fontSize: '0.75rem',
                      fontWeight: 500,
                      backgroundColor: `${s.color}14`,
                      color: s.color,
                      '& .MuiChip-label': { px: 1 },
                    }}
                    icon={
                      <Box
                        component="span"
                        sx={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          backgroundColor: s.color,
                          ml: 0.75,
                        }}
                      />
                    }
                  />
                ))}
              </Box>
            </Box>
          )}

          {/* Highest risk contacts */}
          {contacts.length > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
              <Typography
                variant="caption"
                sx={{
                  color: "text.secondary",
                  fontWeight: 500
                }}>
                {t('summary.highestRisk')}
              </Typography>
              <Box sx={{ display: 'flex', gap: 1.5, minWidth: 0 }}>
                {contacts.map((contact, idx) => (
                  <Typography key={idx} variant="body2" noWrap sx={{
                    fontWeight: 600
                  }}>
                    {contact.contactName}{' '}
                    <Box
                      component="span"
                      sx={{
                        color: 'text.secondary',
                        fontWeight: 400,
                        fontSize: '0.75rem',
                      }}
                    >
                      {t(`patterns.${contact.pattern}`)} ({contact.severity}/10)
                    </Box>
                  </Typography>
                ))}
              </Box>
            </Box>
          )}
        </Box>

        {/* Action */}
        <Box sx={{ flexShrink: 0, ml: 'auto' }}>
          <Link
            to="/behavioral-alerts"
            style={{
              textDecoration: 'none',
              color: designTokens.colors.error.main,
              fontWeight: 600,
              fontSize: '0.875rem',
              whiteSpace: 'nowrap',
            }}
          >
            {t('summary.viewAll')} &rarr;
          </Link>
        </Box>
      </Box>
    </AnimatedCard>
  );
}
