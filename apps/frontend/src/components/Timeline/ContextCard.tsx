import {
  Box,
  Drawer,
  Typography,
  IconButton,
  Divider,
  Button,
  Chip,
  Paper,
} from '@mui/material';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { designTokens } from '../../theme';
import { TimelineEvent } from './TimelineVisualization';

interface ContextMessage {
  id: string;
  content: string;
  senderName: string;
  timestamp: string;
  isHighlighted?: boolean;
}

interface ContextCardProps {
  open: boolean;
  onClose: () => void;
  event: TimelineEvent | null;
  messages?: ContextMessage[];
  reasoning?: string;
  onViewFullChat?: () => void;
}

const getEventTypeColor = (type: TimelineEvent['type']): string => {
  switch (type) {
    case 'detection':
      return designTokens.colors.warning.main;
    case 'alert':
      return designTokens.colors.error.main;
    case 'anomaly':
      return '#F97316';
    case 'first_message':
      return designTokens.colors.primary.main;
    default:
      return designTokens.colors.info.main;
  }
};

export function ContextCard({
  open,
  onClose,
  event,
  messages = [],
  reasoning,
  onViewFullChat,
}: ContextCardProps) {
  const { t, i18n } = useTranslation('timeline');

  if (!event) return null;

  const eventColor = getEventTypeColor(event.type);

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: {
            width: { xs: '100%', sm: 400 },
            maxWidth: '100%',
            backgroundColor: 'background.default',
          },
        }
      }}
    >
      <AnimatePresence mode="wait">
        {event && (
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            transition={{ duration: 0.2 }}
            style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
          >
            {/* Header */}
            <Box
              sx={{
                p: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid rgba(0,0,0,0.08)',
                background: `linear-gradient(135deg, ${eventColor}10 0%, transparent 100%)`,
              }}
            >
              <Box>
                <Typography variant="h6" sx={{
                  fontWeight: 600
                }}>
                  {t('context.title')}
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5 }}>
                  <Chip
                    size="small"
                    label={t(`timeline.${event.type}`)}
                    sx={{
                      backgroundColor: `${eventColor}20`,
                      color: eventColor,
                      fontWeight: 600,
                      height: 24,
                    }}
                  />
                  <Typography variant="caption" sx={{
                    color: "text.secondary"
                  }}>
                    {new Date(event.date).toLocaleDateString(i18n.language, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </Typography>
                </Box>
              </Box>

              <IconButton onClick={onClose} edge="end">
                <CloseIcon />
              </IconButton>
            </Box>

            {/* Content */}
            <Box sx={{ flex: 1, overflow: 'auto', p: 2 }}>
              {/* Event description */}
              {event.description && (
                <Box sx={{ mb: 3 }}>
                  <Typography variant="subtitle2" gutterBottom sx={{
                    color: "text.secondary"
                  }}>
                    Details
                  </Typography>
                  <Typography variant="body2">{event.description}</Typography>
                  {event.riskScore !== undefined && (
                    <Typography
                      variant="body2"
                      sx={{
                        mt: 1,
                        color:
                          event.riskScore >= 60
                            ? designTokens.colors.error.main
                            : event.riskScore >= 30
                            ? designTokens.colors.warning.main
                            : designTokens.colors.success.main,
                        fontWeight: 600,
                      }}
                    >
                      Risk Score: {event.riskScore.toFixed(0)}
                    </Typography>
                  )}
                </Box>
              )}

              {/* AI Reasoning */}
              {reasoning && (
                <Box sx={{ mb: 3 }}>
                  <Typography variant="subtitle2" gutterBottom sx={{
                    color: "text.secondary"
                  }}>
                    {t('context.reasoning')}
                  </Typography>
                  <Paper
                    elevation={0}
                    sx={{
                      p: 2,
                      backgroundColor: 'rgba(0,0,0,0.02)',
                      borderRadius: 2,
                      border: '1px solid rgba(0,0,0,0.08)',
                    }}
                  >
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                      {reasoning}
                    </Typography>
                  </Paper>
                </Box>
              )}

              {/* Context Messages */}
              {messages.length > 0 && (
                <Box>
                  <Typography variant="subtitle2" gutterBottom sx={{
                    color: "text.secondary"
                  }}>
                    Surrounding Messages ({messages.length})
                  </Typography>

                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    {messages.map((message) => (
                      <motion.div
                        key={message.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                      >
                        <Paper
                          elevation={0}
                          sx={{
                            p: 1.5,
                            backgroundColor: message.isHighlighted
                              ? `${eventColor}10`
                              : 'rgba(0,0,0,0.02)',
                            borderRadius: 2,
                            border: message.isHighlighted
                              ? `2px solid ${eventColor}`
                              : '1px solid rgba(0,0,0,0.08)',
                          }}
                        >
                          <Box
                            sx={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              mb: 0.5,
                            }}
                          >
                            <Typography variant="caption" sx={{
                              fontWeight: 600
                            }}>
                              {message.senderName}
                            </Typography>
                            <Typography variant="caption" sx={{
                              color: "text.secondary"
                            }}>
                              {new Date(message.timestamp).toLocaleTimeString(
                                i18n.language,
                                { hour: '2-digit', minute: '2-digit' },
                              )}
                            </Typography>
                          </Box>
                          <Typography variant="body2">{message.content}</Typography>
                        </Paper>
                      </motion.div>
                    ))}
                  </Box>
                </Box>
              )}

              {messages.length === 0 && !reasoning && (
                <Box
                  sx={{
                    textAlign: 'center',
                    py: 4,
                    color: 'text.secondary',
                  }}
                >
                  <Typography variant="body2">No context available</Typography>
                </Box>
              )}
            </Box>

            {/* Footer */}
            {onViewFullChat && (
              <>
                <Divider />
                <Box sx={{ p: 2 }}>
                  <Button
                    variant="outlined"
                    fullWidth
                    startIcon={<OpenInNewIcon />}
                    onClick={onViewFullChat}
                    sx={{
                      borderColor: 'rgba(0,0,0,0.12)',
                      '&:hover': {
                        borderColor: designTokens.colors.primary.main,
                        backgroundColor: `${designTokens.colors.primary.main}08`,
                      },
                    }}
                  >
                    {t('context.viewFullChat')}
                  </Button>
                </Box>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Drawer>
  );
}

export default ContextCard;
