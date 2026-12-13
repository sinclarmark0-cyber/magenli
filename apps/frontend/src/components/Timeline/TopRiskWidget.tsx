import {
  Card,
  CardHeader,
  CardContent,
  Box,
  Typography,
  Skeleton,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  Chip,
  Button,
} from '@mui/material';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import TrendingFlatIcon from '@mui/icons-material/TrendingFlat';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { timelineApi, TopRiskContact } from '../../services/api';
import { designTokens } from '../../theme';
import { useAccountStore } from '../../store/accountStore';

interface TopRiskWidgetProps {
  limit?: number;
}

const getRiskColor = (score: number): string => {
  if (score < 30) return designTokens.colors.success.main;
  if (score < 60) return designTokens.colors.warning.main;
  if (score < 80) return '#F97316';
  return designTokens.colors.error.main;
};

const getTrendIcon = (trend: TopRiskContact['trend'], change: number) => {
  const iconSize = { fontSize: 18 };
  switch (trend) {
    case 'increasing':
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <TrendingUpIcon sx={{ ...iconSize, color: designTokens.colors.error.main }} />
          <Typography
            variant="caption"
            sx={{ color: designTokens.colors.error.main, fontWeight: 600 }}
          >
            +{change.toFixed(0)}
          </Typography>
        </Box>
      );
    case 'decreasing':
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <TrendingDownIcon sx={{ ...iconSize, color: designTokens.colors.success.main }} />
          <Typography
            variant="caption"
            sx={{ color: designTokens.colors.success.main, fontWeight: 600 }}
          >
            {change.toFixed(0)}
          </Typography>
        </Box>
      );
    default:
      return <TrendingFlatIcon sx={{ ...iconSize, color: designTokens.colors.warning.main }} />;
  }
};

export function TopRiskWidget({ limit = 5 }: TopRiskWidgetProps) {
  const { t } = useTranslation('timeline');
  const navigate = useNavigate();
  const { selectedAccountId } = useAccountStore();

  const { data, isLoading, error } = useQuery({
    queryKey: ['topRiskContacts', selectedAccountId, limit],
    queryFn: () => timelineApi.getTopRiskContacts(limit),
    enabled: !!selectedAccountId,
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <Card>
        <CardHeader title={<Skeleton width={150} />} />
        <CardContent>
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} height={48} sx={{ mb: 1 }} />
          ))}
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent>
          <Typography color="error">Failed to load risk data</Typography>
        </CardContent>
      </Card>
    );
  }

  const contacts = data || [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: 0.2 }}
    >
      <Card>
        <CardHeader
          title={t('topRisk.title')}
          subheader={t('topRisk.subtitle')}
          slotProps={{
            title: { variant: 'h6', fontWeight: 600 }
          }}
        />
        <CardContent sx={{ pt: 0 }}>
          {contacts.length === 0 ? (
            <Box
              sx={{
                textAlign: 'center',
                py: 3,
                color: 'text.secondary',
              }}
            >
              <Typography variant="body2">{t('topRisk.noContacts')}</Typography>
            </Box>
          ) : (
            <List disablePadding>
              {contacts.map((contact, index) => (
                <motion.div
                  key={contact.chatId}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, delay: index * 0.05 }}
                >
                  <ListItem
                    sx={{
                      px: 1.5,
                      py: 1,
                      borderRadius: 2,
                      mb: 0.5,
                      '&:hover': {
                        backgroundColor: 'rgba(0,0,0,0.02)',
                      },
                      cursor: 'pointer',
                    }}
                    onClick={() => navigate({ to: `/timeline/${contact.chatId}` })}
                  >
                    {/* Rank indicator */}
                    <Box
                      sx={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        backgroundColor: 'rgba(0,0,0,0.05)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        mr: 1.5,
                        flexShrink: 0,
                      }}
                    >
                      <Typography variant="caption" sx={{
                        fontWeight: 600
                      }}>
                        {index + 1}
                      </Typography>
                    </Box>

                    <ListItemText
                      primary={
                        <Typography
                          variant="body2"
                          sx={{
                            fontWeight: 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            maxWidth: 150
                          }}>
                          {contact.contactName || 'Unknown Contact'}
                        </Typography>
                      }
                      secondary={getTrendIcon(contact.trend, contact.riskChange)}
                    />

                    <ListItemSecondaryAction>
                      <Chip
                        size="small"
                        label={contact.currentRiskScore.toFixed(0)}
                        sx={{
                          backgroundColor: `${getRiskColor(contact.currentRiskScore)}20`,
                          color: getRiskColor(contact.currentRiskScore),
                          fontWeight: 700,
                          minWidth: 40,
                        }}
                      />
                    </ListItemSecondaryAction>
                  </ListItem>
                </motion.div>
              ))}
            </List>
          )}

          {/* View all button */}
          <Box sx={{ mt: 2, pt: 1.5, borderTop: '1px solid rgba(0,0,0,0.08)' }}>
            <Button
              fullWidth
              endIcon={<ArrowForwardIcon />}
              onClick={() => navigate({ to: '/timeline' })}
              sx={{
                color: 'text.secondary',
                '&:hover': {
                  color: designTokens.colors.primary.main,
                  backgroundColor: `${designTokens.colors.primary.main}08`,
                },
              }}
            >
              {t('topRisk.viewAll')}
            </Button>
          </Box>
        </CardContent>
      </Card>
    </motion.div>
  );
}

export default TopRiskWidget;
