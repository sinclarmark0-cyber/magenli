import {
  Card,
  CardContent,
  CardHeader,
  Chip,
  Typography,
  Box,
  IconButton,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  Schedule as ScheduleIcon,
} from '@mui/icons-material';
import { Statistics } from '../../services/api';
import { designTokens } from '../../theme';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDisplayName } from '../../utils/formatters';
import { ContactAvatar } from '../ContactAvatar';
import { useAccountStore } from '../../store/accountStore';

interface RecentDetectionsProps {
  detections: Statistics['recentDetections'];
}

const categoryColors: Record<string, { bg: string; text: string }> = {
  THREATS_VIOLENCE: {
    bg: designTokens.colors.error.main,
    text: 'white',
  },
  HARASSMENT: {
    bg: designTokens.colors.warning.main,
    text: 'white',
  },
  HATE_SPEECH: {
    bg: designTokens.colors.error.main,
    text: 'white',
  },
  SEXUAL_CONTENT: {
    bg: designTokens.colors.warning.main,
    text: 'white',
  },
  SELF_HARM: {
    bg: designTokens.colors.error.main,
    text: 'white',
  },
  RUDE_DISRESPECTFUL: {
    bg: designTokens.colors.warning.main,
    text: 'white',
  },
};

interface DetectionCardProps {
  detection: Statistics['recentDetections'][0];
}

function DetectionCard({ detection }: DetectionCardProps) {
  const [expanded, setExpanded] = useState(false);
  const { t } = useTranslation('detections');
  const { selectedAccountId } = useAccountStore();
  const colors = categoryColors[detection.category] || {
    bg: designTokens.colors.accent.main,
    text: 'white',
  };

  return (
    <Card
        sx={{
          transition: `all ${designTokens.transitions.quick} ease-out`,
          '&:hover': {
            boxShadow: designTokens.shadows.level2,
          },
        }}
      >
      <CardContent>
        {/* Header with category and confidence */}
        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            mb: 2,
            flexWrap: "wrap",
            gap: 1
          }}>
          <Chip
            label={t(`categories.${detection.category}`) || detection.category}
            sx={{
              bgcolor: colors.bg,
              color: colors.text,
              fontWeight: 500,
              fontSize: '0.875rem',
            }}
          />
          <Chip
            label={`${detection.confidence}% ${t('table.confidence')}`}
            variant="outlined"
            size="small"
            sx={{
              borderColor: colors.bg,
              color: colors.bg,
              fontWeight: 500,
            }}
          />
        </Box>

        {/* Sender and chat info */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            mb: 1
          }}>
          <ContactAvatar
            name={detection.Message?.senderName || t('dialog.unknown')}
            jid={detection.Message?.senderId}
            accountId={selectedAccountId}
            size="small"
          />
          <Typography variant="body2" sx={{
            fontWeight: 600
          }}>
            {formatDisplayName(detection.Message?.senderName, null, t('dialog.unknown'))}
          </Typography>
          {detection.Message?.chatName && (
            <>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                {t('inChat')}
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontWeight: 500,
                  color: "primary.main"
                }}>
                {formatDisplayName(detection.Message.chatName, null, 'Chat')}
              </Typography>
            </>
          )}
        </Box>

        {/* Timestamp */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            mb: 2
          }}>
          <ScheduleIcon
            sx={{
              fontSize: '1rem',
              color: 'text.secondary',
            }}
          />
          <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>
            {new Date(detection.createdAt).toLocaleString()}
          </Typography>
        </Box>

        {/* Reasoning preview/full */}
        <Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              display: expanded ? 'block' : '-webkit-box',
              WebkitLineClamp: expanded ? 'unset' : 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              lineHeight: 1.6
            }}>
            {detection.reasoning}
          </Typography>
          {detection.reasoning && detection.reasoning.length > 100 && (
            <Box
              sx={{
                display: "flex",
                justifyContent: "center",
                mt: 1
              }}>
                <IconButton
                  onClick={() => setExpanded(!expanded)}
                  size="small"
                  sx={{
                    transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: `transform ${designTokens.transitions.quick} ease-out`,
                  }}
                >
                  <ExpandMoreIcon />
                </IconButton>
            </Box>
          )}
        </Box>
      </CardContent>
    </Card>
  );
}

export function RecentDetections({ detections }: RecentDetectionsProps) {
  const { t } = useTranslation('detections');
  const { selectedAccountId } = useAccountStore();

  if (detections.length === 0) {
    return (
      <Card>
        <CardHeader
          title={t('recentDetections')}
          slotProps={{
            title: {
              variant: 'h6',
              fontWeight: 600,
            }
          }}
        />
        <CardContent>
          <Box
            sx={{
              py: 6,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 2,
            }}
          >
            {/* Placeholder for empty state illustration */}
            <Box
              sx={{
                width: 120,
                height: 120,
                borderRadius: '50%',
                backgroundColor: 'success.50',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Typography variant="h1" sx={{ color: 'success.main', opacity: 0.5 }}>
                ✓
              </Typography>
            </Box>
            <Typography
              variant="h6"
              align="center"
              sx={{
                color: "text.primary",
                fontWeight: 600
              }}>
              {t('allClear')}
            </Typography>
            <Typography variant="body2" align="center" sx={{
              color: "text.secondary"
            }}>
              {t('noRecentDetections')}
            </Typography>
          </Box>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title={t('recentDetections')}
        subheader={`${t('last7Days')} • ${detections.length} ${detections.length === 1 ? t('detection') : t('detections')}`}
        slotProps={{
          title: {
            variant: 'h6',
            fontWeight: 600,
          },

          subheader: {
            variant: 'body2',
            fontWeight: 500,
          }
        }} />
      <CardContent sx={{ pt: 0 }}>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {detections.map((detection) => (
            <DetectionCard
              key={detection.id}
              detection={detection}
            />
          ))}
        </Box>
      </CardContent>
    </Card>
  );
}
